import { atomicAdd, atomicLoad, Loop, storage } from 'three/tsl'
import type { Node, StorageBufferAttribute, StorageBufferNode } from 'three/webgpu'

// @types/three trails three's runtime: these TSL helpers work, but their typings are too
// narrow for how the snow build uses them. Each shim calls the real function unchanged and
// only states the type the runtime actually returns.

type IntStorage = (value: StorageBufferAttribute, type: 'int', count: number) => StorageBufferNode<'int'>

/** storage() of signed ints: the typings only offer float, uint, vecN and structs. */
export const createIntStorage = (attribute: StorageBufferAttribute, count: number) =>
  (storage as unknown as IntStorage)(attribute, 'int', count)

/** atomicAdd() on a uint counter, typed as the counter's previous value. */
export const atomicAddUint = (pointer: Node, value: Node<'uint'>) =>
  atomicAdd(pointer, value) as unknown as Node<'uint'>

/** atomicLoad() on a uint counter, typed as its value. */
export const atomicLoadUint = (pointer: Node) => atomicLoad(pointer) as unknown as Node<'uint'>

interface NamedIntRange {
  start: Node<'int'>
  end: Node<'int'>
  type: 'int'
  condition: string
  name: string
}
type NamedIntLoop = (range: NamedIntRange, body: (inputs: Record<string, Node<'int'>>) => void) => Node

/**
 * Loop from `first` to `last` inclusive, under its own variable name. Nested loops need
 * distinct names: unnamed they all declare `i`, and the inner one would shadow the outer.
 * The typings don't accept `name` yet, though the runtime does.
 */
export const loopInclusive = (
  name: string,
  first: Node<'int'>,
  last: Node<'int'>,
  body: (index: Node<'int'>) => void
) =>
  (Loop as unknown as NamedIntLoop)({ start: first, end: last, type: 'int', condition: '<=', name }, (inputs) =>
    body(inputs[name])
  )
