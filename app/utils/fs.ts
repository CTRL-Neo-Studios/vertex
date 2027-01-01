import {exists, remove, rename, stat} from "@tauri-apps/plugin-fs";
import {basename, dirname as systemDirname, join as systemJoin} from "@tauri-apps/api/path";
import {slashed} from "#shared/utils/fs/filenames";

/** The system's own, as Vertex writes paths. */
export const join = async (...parts: string[]) => slashed(await systemJoin(...parts))
export const dirname = async (path: string) => slashed(await systemDirname(path))

/** Renames/moves `from` to `to`; refuses to overwrite, but allows case-only renames on case-insensitive disks. */
export async function relocatePath(from: string, to: string) {
    if (from.toLowerCase() !== to.toLowerCase() && await exists(to)) throw new Error(`"${to}" already exists.`)
    await rename(from, to)
    return to
}

/** Renames in place. A file keeps its extension when `newName` has none. Returns the new path. */
export async function renamePath(path: string, newName: string) {
    newName = newName.trim()
    if (!newName) throw new Error('A new name is required.')
    const old = await basename(path)
    const dot = old.lastIndexOf('.')
    if (dot > 0 && newName.lastIndexOf('.') <= 0 && (await stat(path)).isFile) newName += old.slice(dot)
    return relocatePath(path, await join(await dirname(path), newName))
}

/** Deletes a file or folder (recursively); a missing path is not an error. */
export async function removePath(path: string) {
    if (await exists(path)) await remove(path, {recursive: true})
}
