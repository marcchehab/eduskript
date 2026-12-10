import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/admin-auth'
import { prisma } from '@/lib/prisma'
import { deleteUserAccount } from '@/lib/account-deletion'
import { invalidateSlugAliases, isSiteSlugTaken, recordSiteSlugRename } from '@/lib/site-slugs'
import { PRIMARY_SITE_ORDER } from '@/lib/sites'
import bcrypt from 'bcryptjs'
import { createTrialSubscription } from '@/lib/trial'
import { revalidateUserSites } from '@/lib/billing-revalidate'
import { assertPioneerGrantable, grantPioneer, PioneerGrantError, PIONEER_PLAN_SLUG } from '@/lib/pioneer'
import { newSiteTheme } from '@/lib/settings'

// GET /api/admin/users/[id] - Get single user
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error, session } = await requireAdmin()
  if (error) return error

  const { id } = await params

  try {
    const userRaw = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        name: true,
        // A user may own several sites; expose the primary slug under the
        // legacy pageSlug field. Full multi-site listing is a separate view.
        sites: { orderBy: PRIMARY_SITE_ORDER, take: 1, select: { slug: true } },
        title: true,
        isAdmin: true,
        requirePasswordReset: true,
        emailVerified: true,
        accountType: true,
        oauthProvider: true,
        isTemporary: true,
        hashedPassword: true,
        createdAt: true,
        updatedAt: true,
      },
    })

    if (!userRaw) {
      return NextResponse.json(
        { error: 'User not found' },
        { status: 404 }
      )
    }

    // Expose only whether a password is set (an email user can have it changed),
    // never the hash itself.
    const { sites, hashedPassword, ...rest } = userRaw
    const user = { ...rest, pageSlug: sites[0]?.slug ?? null, hasPassword: !!hashedPassword }

    return NextResponse.json({ user })
  } catch (error) {
    console.error('Error fetching user:', error)
    return NextResponse.json(
      { error: 'Failed to fetch user' },
      { status: 500 }
    )
  }
}

// PATCH /api/admin/users/[id] - Update user
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error, session } = await requireAdmin()
  if (error) return error

  const { id } = await params

  try {
    const { email, name, pageSlug, title, isAdmin, requirePasswordReset, billingPlan, grantTrial, trialPlanId, trialDays, isTemporary, newPassword, pioneer } = await request.json()

    // Check if user exists
    const existingUser = await prisma.user.findUnique({
      where: { id },
    })

    if (!existingUser) {
      return NextResponse.json(
        { error: 'User not found' },
        { status: 404 }
      )
    }

    // Password change: only for email/password users (no OAuth identity). Hashed
    // here; clears the must-reset flag and verifies the email so login works.
    let hashedPassword: string | undefined
    if (typeof newPassword === 'string' && newPassword.length > 0) {
      if (existingUser.oauthProvider) {
        return NextResponse.json(
          { error: 'Cannot set a password for an OAuth user' },
          { status: 400 }
        )
      }
      if (newPassword.length < 8) {
        return NextResponse.json(
          { error: 'Password must be at least 8 characters' },
          { status: 400 }
        )
      }
      hashedPassword = await bcrypt.hash(newPassword, 12)
    }

    // The admin UI takes the plan slug as free text. Validate before any write:
    // an unknown slug used to be ignored further down, which left
    // user.billingPlan set (e.g. "pro") with no subscription row at all — the
    // user looked paid but had nothing.
    let overridePlan: { id: string } | null = null
    if (billingPlan !== undefined && billingPlan !== 'free') {
      overridePlan = await prisma.plan.findUnique({
        where: { slug: billingPlan },
        select: { id: true },
      })
      if (!overridePlan) {
        return NextResponse.json(
          { error: `No plan with slug "${billingPlan}". Create it under Admin → Plans first.` },
          { status: 400 }
        )
      }
    }

    // Validate email format if provided
    if (email) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
      if (!emailRegex.test(email)) {
        return NextResponse.json(
          { error: 'Invalid email format' },
          { status: 400 }
        )
      }

      // Check if email is taken by another user
      const emailTaken = await prisma.user.findFirst({
        where: {
          email,
          id: { not: id },
        },
      })

      if (emailTaken) {
        return NextResponse.json(
          { error: 'Email already taken by another user' },
          { status: 409 }
        )
      }
    }

    // Refuse a pioneer grant before any write (grantPioneer re-checks below).
    if (pioneer === 'grant') {
      try {
        await assertPioneerGrantable(prisma, id)
      } catch (err) {
        if (err instanceof PioneerGrantError) {
          return NextResponse.json({ error: err.message }, { status: 400 })
        }
        throw err
      }
    }

    // Check if pageSlug is taken (URL slugs are unique across all sites).
    // Old slugs of other users' sites count as taken (src/lib/site-slugs.ts).
    if (pageSlug) {
      if (await isSiteSlugTaken(pageSlug, { userId: id })) {
        return NextResponse.json(
          { error: 'Page slug already taken by another user' },
          { status: 409 }
        )
      }
    }

    // Update user (and Site row when pageSlug changes).
    const updatedUserRaw = await prisma.$transaction(async (tx) => {
      const u = await tx.user.update({
        where: { id },
        data: {
          ...(email && { email }),
          ...(name && { name }),
          ...(title !== undefined && { title: title || null }),
          ...(isAdmin !== undefined && { isAdmin }),
          ...(requirePasswordReset !== undefined && { requirePasswordReset }),
          ...(billingPlan !== undefined && { billingPlan }),
          ...(isTemporary !== undefined && { isTemporary }),
          ...(hashedPassword && { hashedPassword, requirePasswordReset: false, emailVerified: existingUser.emailVerified ?? new Date() }),
        },
        select: {
          id: true,
          email: true,
          name: true,
          title: true,
          isAdmin: true,
          billingPlan: true,
          requirePasswordReset: true,
          emailVerified: true,
          createdAt: true,
          updatedAt: true,
        },
      })

      // pageSlug edits the user's PRIMARY site (userId is no longer unique).
      // Granting an *additional* site is a separate admin action.
      const primarySite = await tx.site.findFirst({
        where: { userId: id },
        orderBy: PRIMARY_SITE_ORDER,
        select: { id: true, slug: true },
      })
      let siteSlug: string | null = primarySite?.slug ?? null
      if (pageSlug) {
        if (primarySite) {
          const updated = await tx.site.update({
            where: { id: primarySite.id },
            data: { slug: pageSlug },
          })
          siteSlug = updated.slug
          if (primarySite.slug !== updated.slug) {
            await recordSiteSlugRename(tx, { siteId: primarySite.id, userId: id, oldSlug: primarySite.slug, newSlug: updated.slug })
          }
        } else {
          const created = await tx.site.create({
            data: { slug: pageSlug, userId: id, ...newSiteTheme() },
          })
          siteSlug = created.slug
        }
      }

      // Admin-granted plan: replace every running subscription with a fresh
      // admin-granted row (no payrexxSubId), in the same transaction as
      // user.billingPlan. Re-pointing an existing row used to leave a
      // Payrexx-paid subscription's token in place, so the renewal cron
      // charged the card the new plan's price; it also left a parallel
      // trialing row behind. Cancelling a paid row does not refund anything.
      if (overridePlan) {
        await tx.subscription.updateMany({
          where: { userId: id, status: { in: ['active', 'trialing', 'past_due'] } },
          data: { status: 'cancelled', cancelledAt: new Date() },
        })
        await tx.subscription.create({
          data: {
            userId: id,
            planId: overridePlan.id,
            status: 'active',
            // No payrexxSubId — admin-granted
          },
        })
      } else if (billingPlan === 'free') {
        // Cancel active, trialing AND past_due subscriptions. Trials used to
        // survive this, leaving billingPlan='free' next to a live trial — the
        // admin list then showed the contradictory label "free (trial)".
        await tx.subscription.updateMany({
          where: { userId: id, status: { in: ['active', 'trialing', 'past_due'] } },
          data: { status: 'cancelled', cancelledAt: new Date() },
        })
      }

      return { ...u, pageSlug: siteSlug }
    })
    const updatedUser = updatedUserRaw

    // Admin grant trial
    if (grantTrial) {
      // Cancel any existing running subscription first
      await prisma.subscription.updateMany({
        where: { userId: id, status: { in: ['active', 'trialing', 'past_due'] } },
        data: { status: 'cancelled', cancelledAt: new Date() },
      })
      await prisma.user.update({
        where: { id },
        data: { billingPlan: 'free' },
      })
      const trial = await createTrialSubscription(id, trialPlanId || undefined, trialDays || undefined)
      if (!trial) {
        return NextResponse.json(
          { error: 'No trial plan configured. Set a plan with isDefaultTrial=true first.' },
          { status: 400 }
        )
      }
    }

    // Pioneer programme (src/lib/pioneer.ts): open-ended; ended by setting
    // billingPlan 'free' above, which cancels every active subscription.
    let pioneerResult: { alreadyPioneer: boolean } | undefined
    if (pioneer === 'grant') {
      try {
        pioneerResult = await grantPioneer(id)
      } catch (err) {
        if (err instanceof PioneerGrantError) {
          return NextResponse.json({ error: err.message }, { status: 400 })
        }
        throw err
      }
    }

    // A slug change adds an alias (src/lib/site-slugs.ts); refresh the map the
    // proxy redirects from. Cheap and harmless when nothing changed.
    if (pageSlug) invalidateSlugAliases()

    // Public pages cache billingPlan (paid gates, supporter badge)
    if (billingPlan !== undefined || grantTrial || pioneerResult) {
      await revalidateUserSites(id)
    }

    return NextResponse.json({
      user: pioneerResult ? { ...updatedUser, billingPlan: PIONEER_PLAN_SLUG } : updatedUser,
      ...(pioneerResult && { pioneer: pioneerResult }),
    })
  } catch (error) {
    console.error('Error updating user:', error)
    return NextResponse.json(
      { error: 'Failed to update user' },
      { status: 500 }
    )
  }
}

// DELETE /api/admin/users/[id] - Delete user
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error, session } = await requireAdmin()
  if (error) return error

  const { id } = await params

  try {
    // Prevent deleting yourself
    if (session?.user?.id === id) {
      return NextResponse.json(
        { error: 'Cannot delete your own account' },
        { status: 400 }
      )
    }

    // Check if user exists
    const user = await prisma.user.findUnique({
      where: { id },
    })

    if (!user) {
      return NextResponse.json(
        { error: 'User not found' },
        { status: 404 }
      )
    }

    // Same path as self-deletion: shared skripts/pages go to co-authors,
    // sole-author content is deleted (src/lib/account-deletion.ts).
    await deleteUserAccount(id, 'transfer')

    return NextResponse.json({ success: true, message: 'User deleted successfully' })
  } catch (error) {
    console.error('Error deleting user:', error)
    return NextResponse.json(
      { error: 'Failed to delete user' },
      { status: 500 }
    )
  }
}
