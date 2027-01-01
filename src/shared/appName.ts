/**
 * The product's name as people see it: the macOS menu (and its About, Hide and
 * Quit items), window titles, and the packaged app. Keep electron-builder.yml's
 * `productName` equal to this; `test/app-name.test.cjs` holds them together.
 */
export const APP_NAME = "Virtual Office";

/** The data folder under Application Support. Pinned explicitly so a future
 *  rename of the app never moves it (Electron would otherwise derive the folder
 *  from the name and start empty). Was `munder-difflin`; the owner chose a clean
 *  folder over carrying old data forward (2026-09-24). */
export const APP_DATA_DIR = 'dontbemichael';

