import Database from 'better-sqlite3'

/**
 * Vitest runs each test file in a worker thread. When the last worker using
 * better-sqlite3 exits, Node unloads the native library, and then the exiting
 * worker's final garbage collection calls back into it: a segmentation fault.
 * Loading the library here, on the main thread, keeps it in memory for the
 * whole run. See docs/MAINTENANCE.md section 8.
 */
export default function keepSqliteLoaded(): void {
  new Database(':memory:').close()
}
