import { describe, it, expect } from 'vitest'
import {
  withStyleWidth,
  findTable, layout, cellAt, editTable, setCellText, serializeTable, cellDisplayText, cellSourceText,
  insertRow, deleteRow, insertColumn, deleteColumn, setColumnAlign, setCellsAlign, setHeader, mergeCells, mergeRect,
  splitCell, setColumnWidths, needsHtml, type TableModel,
} from '@/lib/table-source'

const at = (m: TableModel, r: number, i: number) => cellAt(m, r, i)!
const op = (content: string, line: number, f: (m: TableModel) => TableModel | null) => editTable(content, line, f)

const PIPE = [
  '# Title', //             1
  '',
  '| Name | Age |', //       3
  '| :--- | --: |',
  '| Ann | 12 |',
  '| Bob | 7 |',
  '',
  'After.',
].join('\n')

// Padded the way prettier pads: every column as wide as its longest cell.
const PADDED = [
  '| Name | Age |',
  '| ---- | --- |',
  '| Ann  | 12  |',
  '| Bob  | 7   |',
].join('\n')

describe('findTable: pipe tables', () => {
  it('parses header, rows, alignment and range', () => {
    const m = findTable(PIPE, 3)!
    expect(m.kind).toBe('markdown')
    expect(m.header).toBe(true)
    expect(m.rows.map((r) => r.map((c) => c.text))).toEqual([['Name', 'Age'], ['Ann', '12'], ['Bob', '7']])
    expect(m.rows[1].map((c) => c.align)).toEqual(['left', 'right'])
    expect(PIPE.slice(m.start, m.end)).toBe(PIPE.split('\n').slice(2, 6).join('\n'))
    expect(m.padded).toBe(false)
  })

  it('returns null on a line that is no table, or inside a fence', () => {
    expect(findTable(PIPE, 1)).toBeNull()
    expect(findTable(PIPE, 4)).toBeNull()
    expect(findTable('```\n| a | b |\n| - | - |\n```', 2)).toBeNull()
  })

  it('detects padding', () => {
    expect(findTable(PADDED, 1)!.padded).toBe(true)
  })

  it('handles escaped pipes and missing outer pipes', () => {
    const m = findTable('a | b \\| c\n--|--\n`x\\|y` | 2', 1)!
    expect(m.rows.map((r) => r.map((c) => c.text))).toEqual([['a', 'b \\| c'], ['`x\\|y`', '2']])
    expect(cellDisplayText(m, m.rows[0][1])).toBe('b | c')
  })

  it('reads an empty header row as "no header"', () => {
    const m = findTable('| | |\n|---|---|\n| 1 | 2 |', 1)!
    expect(m.header).toBe(false)
    expect(m.rows).toHaveLength(1)
  })

  it('keeps the blockquote prefix of a table in a callout', () => {
    const src = '> [!note] T\n> | a | b |\n> | --- | --- |\n> | 1 | 2 |\n\nx'
    const m = findTable(src, 2)!
    expect(m.prefix).toBe('> ')
    expect(m.rows).toHaveLength(2)
    const out = op(src, 2, (t) => insertRow(t, at(t, 1, 0), 'below'))!
    expect(out).toBe('> [!note] T\n> | a | b |\n> | --- | --- |\n> | 1 | 2 |\n> |  |  |\n\nx'.replace('|  |  |', '| | |'))
  })
})

describe('roundtrip', () => {
  it('re-serializes a minimal pipe table unchanged', () => {
    const m = findTable(PIPE, 3)!
    expect(serializeTable(m)).toBe('| Name | Age |\n| :--- | ---: |\n| Ann | 12 |\n| Bob | 7 |')
  })

  it('re-serializes a padded pipe table unchanged', () => {
    expect(serializeTable(findTable(PADDED, 1)!)).toBe(PADDED)
  })

  it('writes an empty header row for a headerless table', () => {
    const src = '| | |\n| --- | --- |\n| 1 | 2 |'
    expect(serializeTable(findTable(src, 1)!)).toBe(src)
  })
})

describe('setCellText', () => {
  it('rewrites only that cell', () => {
    const out = setCellText(PIPE, 3, 1, 1, '13')!
    expect(out).toBe(PIPE.replace('| Ann | 12 |', '| Ann | 13 |'))
  })

  it('escapes pipes and turns newlines into <br>', () => {
    const out = setCellText(PIPE, 3, 2, 0, 'a|b\nc')!
    expect(out).toContain('| a\\|b<br>c | 7 |')
    const m = findTable(out, 3)!
    expect(cellDisplayText(m, m.rows[2][0])).toBe('a|b\nc')
  })

  it('does not double-escape an already escaped pipe', () => {
    const m = findTable(PIPE, 3)!
    expect(cellSourceText(m, 'a\\|b')).toBe('a\\|b')
  })

  it('keeps the column width in a padded table when the text fits', () => {
    expect(setCellText(PADDED, 1, 1, 0, 'Eve')).toBe(PADDED.replace('| Ann  |', '| Eve  |'))
    expect(setCellText(PADDED, 1, 1, 0, 'Maximilian')).toBe(PADDED.replace('| Ann  |', '| Maximilian |'))
  })

  it('fills an empty cell with spaces around it', () => {
    expect(setCellText('| a | b |\n|---|---|\n|| x |', 1, 1, 0, 'y')).toBe('| a | b |\n|---|---|\n| y | x |')
    expect(setCellText('| a | b |\n|---|---|\n|    | x |', 1, 1, 0, 'y')).toBe('| a | b |\n|---|---|\n| y | x |')
  })

  it('fills a missing cell of a short row by rewriting the table', () => {
    expect(setCellText('| a | b |\n|---|---|\n| 1 |', 1, 1, 1, '2')).toBe('| a | b |\n| --- | --- |\n| 1 | 2 |')
  })

  it('returns the content unchanged when the text is the same, null when not found', () => {
    expect(setCellText(PIPE, 3, 1, 0, 'Ann')).toBe(PIPE)
    expect(setCellText(PIPE, 3, 9, 0, 'x')).toBeNull()
    expect(setCellText(PIPE, 1, 0, 0, 'x')).toBeNull()
  })
})

describe('row and column operations (pipe tables)', () => {
  it('inserts rows above and below', () => {
    expect(op(PIPE, 3, (m) => insertRow(m, at(m, 1, 0), 'above'))).toContain('| ---: |\n| | |\n| Ann | 12 |')
    expect(op(PIPE, 3, (m) => insertRow(m, at(m, 2, 1), 'below'))).toContain('| Bob | 7 |\n| | |\n\nAfter.')
  })

  it('deletes a row, but never the last one', () => {
    expect(op(PIPE, 3, (m) => deleteRow(m, at(m, 1, 0)))).not.toContain('Ann')
    const one = '| a |\n| --- |\n'
    expect(op(one, 1, (m) => deleteRow(m, at(m, 0, 0)))).toBeNull()
  })

  it('inserts columns left and right, deletes a column', () => {
    expect(op(PIPE, 3, (m) => insertColumn(m, at(m, 0, 0), 'left'))).toContain('| | Name | Age |\n| --- | :--- | ---: |\n| | Ann | 12 |')
    expect(op(PIPE, 3, (m) => insertColumn(m, at(m, 0, 1), 'right'))).toContain('| Name | Age | |')
    expect(op(PIPE, 3, (m) => deleteColumn(m, at(m, 0, 0)))).toContain('| Age |\n| ---: |\n| 12 |')
    expect(op('| a |\n|---|\n| 1 |', 1, (m) => deleteColumn(m, at(m, 0, 0)))).toBeNull()
  })

  it('sets column alignment in the delimiter row', () => {
    expect(op(PIPE, 3, (m) => setColumnAlign(m, at(m, 1, 0), 'center'))).toContain('| :---: | ---: |')
    expect(op(PIPE, 3, (m) => setColumnAlign(m, at(m, 1, 1), null))).toContain('| :--- | --- |')
  })

  it('pads again after a structural change in a padded table', () => {
    expect(op(PADDED, 1, (m) => insertColumn(m, at(m, 0, 1), 'right'))).toBe([
      '| Name | Age |     |',
      '| ---- | --- | --- |',
      '| Ann  | 12  |     |',
      '| Bob  | 7   |     |',
    ].join('\n'))
  })

  it('header row off keeps the row as a body row; on promotes row 0', () => {
    const off = op(PIPE, 3, (m) => setHeader(m, false))!
    expect(off).toContain('| | |\n| :--- | ---: |\n| Name | Age |\n| Ann | 12 |')
    expect(findTable(off, 3)!.header).toBe(false)
    expect(op(off, 3, (m) => setHeader(m, true))).toBe(PIPE.replace('--: |', '---: |'))
  })
})

describe('merge, split, widths → HTML', () => {
  it('merges cells into an HTML table with colspan', () => {
    const out = op(PIPE, 3, (m) => mergeCells(m, 1, 0, 1, 1))!
    expect(out).toBe([
      '# Title',
      '',
      '<table>',
      '<thead>',
      '<tr><th align="left">Name</th><th align="right">Age</th></tr>',
      '</thead>',
      '<tbody>',
      '<tr><td colspan="2" align="left">Ann<br>12</td></tr>',
      '<tr><td align="left">Bob</td><td align="right">7</td></tr>',
      '</tbody>',
      '</table>',
      '',
      'After.',
    ].join('\n'))
  })

  it('merges vertically with rowspan and refuses header/body merges', () => {
    const out = op(PIPE, 3, (m) => mergeCells(m, 1, 1, 2, 1))!
    expect(out).toContain('<tr><td align="left">Ann</td><td rowspan="2" align="right">12<br>7</td></tr>')
    expect(out).toContain('<tr><td align="left">Bob</td></tr>')
    expect(op(PIPE, 3, (m) => mergeCells(m, 0, 0, 1, 0))).toBeNull()
    expect(op(PIPE, 3, (m) => mergeCells(m, 1, 0, 1, 0))).toBeNull()
  })

  it('unescapes pipes when converting', () => {
    const src = '| a | b |\n|---|---|\n| x \\| y | z |'
    expect(op(src, 1, (m) => mergeCells(m, 1, 0, 1, 1))).toContain('<td colspan="2">x | y<br>z</td>')
  })

  it('grows the merge rectangle over cells that stick out', () => {
    const m = findTable(op(PIPE, 3, (t) => mergeCells(t, 1, 1, 2, 1))!, 3)!
    expect(mergeRect(m, 2, 0, 2, 0)).toEqual([2, 0, 2, 0])
    expect(mergeRect(m, 2, 0, 2, 1)).toEqual([1, 0, 2, 1])
  })

  it('splits a merged cell (freed cells take the column alignment); the table stays HTML', () => {
    const merged = op(PIPE, 3, (m) => mergeCells(m, 1, 0, 1, 1))!
    const split = op(merged, 3, (m) => splitCell(m, at(m, 1, 0)))!
    expect(split).toContain('<tr><td align="left">Ann<br>12</td><td align="right"></td></tr>')
    expect(op(split, 3, (m) => splitCell(m, at(m, 1, 0)))).toBeNull()
  })

  it('column widths convert to HTML with a colgroup', () => {
    const out = op(PIPE, 3, (m) => setColumnWidths(m, ['30%', '70%']))!
    expect(out).toContain('<table>\n<colgroup><col style="width: 30%"><col style="width: 70%"></colgroup>\n<thead>')
  })

  it('adds a blank line when text follows the converted table directly', () => {
    const src = '| a | b |\n|---|---|\n| 1 | 2 |\nText'
    // GFM would read "Text" as a row; the model stops at pipe-less lines.
    expect(op(src, 1, (m) => mergeCells(m, 1, 0, 1, 1))).toMatch(/<\/table>\n\nText$/)
  })

  it('needsHtml is false for plain pipe tables', () => {
    expect(needsHtml(findTable(PIPE, 3)!)).toBe(false)
  })
})

const HTML = [
  'Intro',
  '',
  '<table class="grid">', //                         3
  '<colgroup><col style="width: 40%"><col span="2" width="30%"></colgroup>',
  '<thead>',
  '<tr><th>A</th><th>B</th><th>C</th></tr>',
  '</thead>',
  '<tbody>',
  '<tr><td rowspan="2">x **bold**</td><td colspan="2" class="hl">y</td></tr>',
  '<tr>',
  '  <th>row head</th>',
  '  <td align="center">',
  '    multi',
  '  </td>',
  '</tr>',
  '</tbody>',
  '</table>',
].join('\n')

describe('HTML tables', () => {
  it('parses spans, widths, header, row-header cells, attributes', () => {
    const m = findTable(HTML, 3)!
    expect(m.kind).toBe('html')
    expect(m.header).toBe(true)
    expect(m.widths).toEqual(['40%', '30%', '30%'])
    expect(m.tableAttrs).toBe(' class="grid"')
    const { cells, nCols, nRows } = layout(m)
    expect([nRows, nCols]).toEqual([3, 3])
    expect(cells.map((c) => [c.r, c.c, c.text])).toEqual([
      [0, 0, 'A'], [0, 1, 'B'], [0, 2, 'C'],
      [1, 0, 'x **bold**'], [1, 1, 'y'],
      [2, 1, 'row head'], [2, 2, 'multi'],
    ])
    expect(m.rows[1][1].attrs).toBe(' class="hl"')
    expect(m.rows[2][0].th).toBe(true)
    expect(m.rows[2][1].align).toBe('center')
  })

  it('edits one cell in place', () => {
    expect(setCellText(HTML, 3, 2, 1, 'one\ntwo')).toBe(HTML.replace('    multi\n', '    one<br>two\n'))
    expect(setCellText(HTML, 3, 1, 1, 'a|b')).toContain('<td colspan="2" class="hl">a|b</td>')
  })

  it('serializes one row per line, keeping attributes', () => {
    const out = op(HTML, 3, (m) => m)!
    expect(out).toBe([
      'Intro',
      '',
      '<table class="grid">',
      '<colgroup><col style="width: 40%"><col style="width: 30%"><col style="width: 30%"></colgroup>',
      '<thead>',
      '<tr><th>A</th><th>B</th><th>C</th></tr>',
      '</thead>',
      '<tbody>',
      '<tr><td rowspan="2">x **bold**</td><td class="hl" colspan="2">y</td></tr>',
      '<tr><th>row head</th><td align="center">multi</td></tr>',
      '</tbody>',
      '</table>',
    ].join('\n'))
    // Stable: a second pass does not change anything.
    expect(op(out, 3, (m) => m)).toBe(out)
  })

  it('inserts a row through a rowspan and extends it', () => {
    const out = op(HTML, 3, (m) => insertRow(m, at(m, 1, 1), 'below'))!
    expect(out).toContain('<tr><td rowspan="3">x **bold**</td><td class="hl" colspan="2">y</td></tr>\n<tr><td></td><td></td></tr>')
  })

  it('inserts and deletes a column through a colspan, rescaling widths', () => {
    const ins = op(HTML, 3, (m) => insertColumn(m, at(m, 0, 1), 'right'))!
    expect(ins).toContain('<col style="width: 30%"><col style="width: 22.5%"><col style="width: 25%"><col style="width: 22.5%">')
    expect(ins).toContain('<td class="hl" colspan="3">y</td>')
    const del = op(HTML, 3, (m) => deleteColumn(m, at(m, 0, 0)))!
    expect(del).toContain('<col style="width: 50%"><col style="width: 50%">')
    expect(del).toContain('<tr><th>B</th><th>C</th></tr>')
    expect(del).toContain('<tr><td class="hl" colspan="2">y</td></tr>\n<tr><th>row head</th><td align="center">multi</td></tr>')
  })

  it('deletes a row inside a rowspan and shrinks it', () => {
    const out = op(HTML, 3, (m) => deleteRow(m, at(m, 2, 0)))!
    expect(out).toContain('<tbody>\n<tr><td>x **bold**</td><td class="hl" colspan="2">y</td></tr>\n</tbody>')
  })

  it('header off turns the first row into td in tbody', () => {
    const out = op(HTML, 3, (m) => setHeader(m, false))!
    expect(out).not.toContain('<thead>')
    expect(out).toContain('<tbody>\n<tr><td>A</td><td>B</td><td>C</td></tr>')
  })

  it('header on is refused when row 0 spans into row 1', () => {
    const noHead = op(HTML, 3, (m) => deleteRow(setHeader(m, false)!, at(m, 0, 0)))!
    expect(op(noHead, 3, (m) => setHeader(m, true))).toBeNull()
  })

  it('aligns a column', () => {
    const out = op(HTML, 3, (m) => setColumnAlign(m, at(m, 0, 0), 'right'))!
    expect(out).toContain('<th align="right">A</th>')
    expect(out).toContain('<td rowspan="2" align="right">x **bold**</td>')
  })

  it('rejects nested tables and tfoot', () => {
    expect(findTable('<table><tr><td><table><tr><td>x</td></tr></table></td></tr></table>', 1)).toBeNull()
    expect(findTable('<table><tbody><tr><td>x</td></tr></tbody><tfoot><tr><td>y</td></tr></tfoot></table>', 1)).toBeNull()
  })

  it('handles omitted </td> and a caption', () => {
    const m = findTable('<table>\n<caption>Cap</caption>\n<tr><td>a<td>b\n</table>', 1)!
    expect(m.rows[0].map((c) => c.text)).toEqual(['a', 'b'])
    expect(serializeTable(m)).toBe('<table>\n<caption>Cap</caption>\n<tbody>\n<tr><td>a</td><td>b</td></tr>\n</tbody>\n</table>')
  })
})

describe('withStyleWidth', () => {
  it('adds a style attribute', () => {
    expect(withStyleWidth('', '80%')).toBe(' style="width: 80%"')
  })
  it('replaces an existing width and keeps other declarations', () => {
    expect(withStyleWidth(' class="x" style="color: red; width: 50%"', '70%')).toBe(' class="x" style="color: red; width: 70%"')
  })
})

describe('setCellsAlign (HTML tables)', () => {
  it('aligns only the merged cell, not the columns it spans', () => {
    const merged = op(PIPE, 3, (m) => mergeCells(m, 1, 0, 1, 1))!
    const out = op(merged, 3, (m) => setCellsAlign(m, [1, 0, 1, 0], 'center'))!
    expect(out).toContain('<tr><td colspan="2" align="center">Ann<br>12</td></tr>')
    expect(out).toContain('<tr><td align="left">Bob</td><td align="right">7</td></tr>')
    expect(out).toContain('<th align="left">Name</th><th align="right">Age</th>')
  })
})
