/**
 * User-chosen GUI scales, remembered between sessions. 1 = the default size. Changed from the settings sheet (IosSettings.svelte).
 *
 * There are two independent scales:
 *   - `guiScale`          the iOS menus (singleplayer, multiplayer, alts, proxies, ... and the main menu's own settings app)
 *   - `clickGuiScale`     the in-game ClickGUI / HUD Editor / Settings app (routes/clickgui-ios)
 * Changing one never moves the other. Each has its own storage key.
 *
 * The saved value is read again after startup: this module is evaluated before the client's persistent storage has been
 * copied into localStorage, so a page could start with the default instead of the saved value.
 */
import {persistentDataLoaded, setItem} from "../../../integration/persistent_storage";

export const GUI_SCALE_MIN = 0.6;
export const GUI_SCALE_MAX = 1.5;
export const GUI_SCALE_STEP = 0.05;

export type GuiScaleScope = "menu" | "clickgui";

function normalize(value: number): number {
    const clamped = Math.min(GUI_SCALE_MAX, Math.max(GUI_SCALE_MIN, value));
    return Math.round(clamped / GUI_SCALE_STEP) * GUI_SCALE_STEP;
}

function createGuiScale(storageKey: string) {
    function load(): number {
        try {
            const stored = parseFloat(localStorage.getItem(storageKey) ?? "");
            if (Number.isFinite(stored)) {
                return normalize(stored);
            }
        } catch {
            // Storage can be unavailable (private mode, blocked): fall back to the default.
        }
        return 1;
    }

    const state = $state({value: load()});

    function reload(): void {
        state.value = load();
    }

    persistentDataLoaded.then(reload);

    // Changed by another page of the theme (the main menu and the in-game ClickGUI are different pages)
    if (typeof addEventListener === "function") {
        addEventListener("storage", (e) => {
            if (e.key === storageKey) {
                reload();
            }
        });
    }

    function set(value: number): void {
        state.value = normalize(value);
        // Saved in the client's persistent storage too, otherwise the client's older copy overwrites it on the next page load
        setItem(storageKey, String(state.value)).catch(() => {
            // Not persisted, still applied for this session.
        });
    }

    return {state, set};
}

const menuScale = createGuiScale("ios-gui-scale");
const clickGui = createGuiScale("clickgui-gui-scale");

/** scale of the iOS menus (singleplayer, multiplayer, ...) */
export const guiScale = menuScale.state;
export const setGuiScale = menuScale.set;

/** scale of the ClickGUI / HUD Editor / Settings app: independent of `guiScale` */
export const clickGuiScale = clickGui.state;
export const setClickGuiScale = clickGui.set;

export function scaleOf(scope: GuiScaleScope): {value: number} {
    return scope === "clickgui" ? clickGuiScale : guiScale;
}

export function setScaleOf(scope: GuiScaleScope, value: number): void {
    (scope === "clickgui" ? setClickGuiScale : setGuiScale)(value);
}
