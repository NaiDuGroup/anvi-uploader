# Studio graphics library

Vector pictures for the Studio («elements»): `public/studio/graphics/<section>.json` (art) and
`src/lib/studio/graphics/catalog.gen.ts` (names, search words, order). Both are generated.

## Sources

| Set | Version | Licence | Used |
| --- | --- | --- | --- |
| [microsoft/fluentui-emoji](https://github.com/microsoft/fluentui-emoji) | commit `1ffb34c752ecf5d402f04cfb4b392c77f57c54bc` | MIT | "Flat" SVGs |
| [@phosphor-icons/core](https://github.com/phosphor-icons/core) | npm `2.1.1` | MIT | "fill" icons |
| own drawings | `own-*.mjs`, `draw.mjs` | ours | frames, lines, ribbons, badges, holidays |

Licence texts: `src/lib/studio/graphics/licenses/`. Add a set only if its licence allows both printing
on goods for sale and showing inside an editor.

## Regenerate

```sh
git clone https://github.com/microsoft/fluentui-emoji /tmp/fluent && git -C /tmp/fluent checkout 1ffb34c752ecf5d402f04cfb4b392c77f57c54bc
mkdir /tmp/phosphor && (cd /tmp/phosphor && npm pack @phosphor-icons/core@2.1.1 && tar xzf *.tgz)
node scripts/studio-graphics/gen.mjs /tmp/fluent /tmp/phosphor/package
npx vitest run src/lib/studio/graphics
```

## Change the selection

`selection-*.txt`, one graphic per line, in display order:
`id | source | name ro | name ru | name en | extra search words`.

- Source: `f:<Fluent folder>`, `p:<Phosphor icon>` or `o` (own drawing with the same id).
- `~=<colours that stay>;<from>><to>,...` after a source reduces a drawing with more than 8 colours by hand;
  `~#rrggbb` is the colour under its half-transparent details.
- `# section | common search words` starts a section (list in `types.ts`).
- Ids are permanent: they are stored in customers' designs.

The generator refuses strokes, gradients, masks, clip paths, more than 60 paths or 8000 characters.
