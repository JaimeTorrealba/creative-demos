# Mistakes

## Picked a default model by triangle count without checking its layout — 2026-12-02

Chose `MTGWallOfMist.glb` as the snow demo's default because it was static and low-poly, before
reading its node transforms. It is a ~140-unit vista (a 2 m figure in front, towers 20–120 units
back), so fitting it to 4 m would have shrunk the figure to centimetres.

**Instead:** before reusing a GLB, read its node translations/scales and accessor bounds (a
short script over the JSON chunk does it) to learn its real extent and composition.

## Hid the demo's main controls behind `#debug` — 2026-12-02

The user asked for tweakpanes as a feature, and I put them on the shared pane that only shows
with `#debug`, then mentioned it only in the closing summary. They couldn't find the pane, or
the glTF picker inside it.

**Instead:** when the controls are the feature, make them visible by default. Use
`useTweakpane(title, { alwaysVisible: true })` for that; keep `#debug` for real debug tooling.

## Recomputed static snow every frame — 2026-12-02

I settled the snow in the vertex shader each frame (12 map taps plus noise for every vertex)
even though it only changes when the model, the wind or a setting changes. I wrote it off as
"not optimising yet", but the brief asked for real-time performance.

**Instead:** if a result only depends on inputs that rarely change, compute it once into
buffers (a compute pass) and re-run it on change. That's the correct design, not an
optimisation.

## Defaulted to a reused asset instead of a primitive — 2026-12-02

For a demo meant to work on "any model", a neutral primitive shows the effect best and has
no scale or composition surprises. Start new geometry demos on a primitive unless asked otherwise.

## Didn't read the reference the user pointed to — 2026-12-05

The first prompt said to look at old Blender's snow, and I designed from memory instead of
reading the Real Snow add-on's source. Real Snow centres metaballs on the surface, so its
snow is embedded by construction. My offset sheet floated, and the user had to send me back
to the source.

**Instead:** when the user names a reference implementation, fetch and read its code before
designing.

## Clipped a lifted sheet and called it a snow edge — 2026-12-05

The snow shell was clipped where coverage fell below a cutoff while its thickness there was
still about 40% of full depth (sqrt profile). That left a visible gap under every snow edge,
and the gap grew with depth. A snow body has to touch the surface wherever it ends.

**Instead:** check every boundary of an effect for continuity with what it sits on before
handing it over. Here that meant thickness → 0 exactly where the cut happens, or a body that
is sunk into the surface.

## Assumed a shared GPU buffer gets every usage it needs — 2026-12-06

The snow mesh's index buffer is written by a compute pass and read as an index buffer. three
creates a buffer with the usage flags of whichever role touches it first, and the compute
pass ran before the first draw, so the buffer was created without the Index flag and the
draw failed validation. I had checked that three adds STORAGE to index buffers, but not what
happens when the storage role comes first.

**Instead:** when one buffer plays two roles (compute output and vertex, index or indirect
input), check in three's `Attributes.update` / backend `create*Attribute` which role creates
it, and make sure the role with the stricter flags goes first.

## Several identical atomics in one GPU thread lost most z-axis quads — 2026-12-06

The GPU Surface Nets quad pass reserved index slots with one `atomicAdd` per axis: three
calls with identical text in the same thread. The vertices came out right, but 65% of the
z-axis quads were lost. The mesh was full of holes, and the model showed through as dark
dots. I first blamed the new realism features and wrote a list of guesses before measuring.

**Instead:** have each GPU thread reserve all of its output with one atomic, then write at
offsets. When a GPU build looks wrong, read the buffers back and check them against the
known-good CPU version (counts per stage, then topology) before guessing at causes.

## Wrote TSL that runs but doesn't type-check — 2026-12-07

The snow demo worked in the dev server (Vite doesn't type-check), but `pnpm build` on Netlify
failed with 33 errors. `@types/three` (0.184) trails `three` (0.186). Atomics return an
operator-less `AtomicFunctionNode`, `storage()` has no `'int'` overload, `Loop` rejects
`name`, the `materialColor` accessors have no node type, `UniformNode` takes two type
arguments, `min()`/`max()` are typed for floats only (use `select` for int/uint), and
tweakpane's params need a type alias, not an interface. My first fix missed the `min()` one.

**Instead:** when writing TSL, check the `.d.ts` of each less common helper before using it
(gpgpu, storage, Loop, material accessors). Where the typings are too narrow, go through the
typed shims in `snow/tsl-shims.ts` instead of casting inline. Remember that `pnpm dev`
proves nothing about the build.
