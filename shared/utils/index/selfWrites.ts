/**
 * Remembers paths the app itself just wrote or renamed, so the file watcher can tell our own
 * changes from external ones and not process them twice.
 */
export class RecentWrites {
    private until = new Map<string, number>()
    private saved = new Map<string, string>()

    constructor(private windowMs = 1500, private now: () => number = Date.now) {}

    mark(...paths: string[]) {
        const t = this.now() + this.windowMs
        for (const path of paths) {
            this.saved.delete(path)
            this.until.set(path, t)
        }
    }

    /** A different write in the same watcher window is not our echo. Hold the text only for that window. */
    record(path: string, text: string) {
        const expires = this.now() + this.windowMs
        this.until.set(path, expires)
        this.saved.set(path, text)
        setTimeout(() => {
            if (this.until.get(path) !== expires) return
            this.saved.delete(path)
            this.until.delete(path)
        }, this.windowMs)
    }

    /** Structural operations don't carry text. For saves, decide only after reading the settled batch. */
    structural(path: string) {
        return !this.saved.has(path) && this.has(path)
    }

    echo(path: string, text: string | undefined) {
        if (!this.has(path)) return false
        if (!this.saved.has(path) || this.saved.get(path) === text) return true
        this.until.delete(path)
        this.saved.delete(path)
        return false
    }

    /** True if `path` was marked within the window. Expired entries are dropped. */
    has(path: string) {
        const t = this.until.get(path)
        if (t === undefined) return false
        if (t >= this.now()) return true
        this.saved.delete(path)
        this.until.delete(path)
        return false
    }
}
