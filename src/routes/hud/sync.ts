import {get} from "svelte/store";
import {getComponentSettings, setComponentAlignment, setComponentSettings} from "../../integration/rest";
import type {Alignment, HudComponent} from "../../integration/types";
import {applyLayout, clientMismatches, componentKeys, nameOfKey, sameAlignment, type FrozenLayout, type StoredPositions} from "./layout";
import {frozenLayout, positions} from "./positions";
import {currentAdd, reloadHud} from "./reload";

/**
 * Tells the client what the theme's layout says is on. The theme draws its own layout whatever the client's lists say (see
 * positions.ts), but the client switches vanilla HUD parts off by the state IT has (an enabled Hotbar hides the vanilla hotbar,
 * Effects the effect icons, Scoreboard the scoreboard, ...). A component the theme hid without the client taking it left the vanilla part
 * hidden too. So every list that comes in is compared with the layout, and the difference is sent to the client.
 */
const RETRY_AFTER_MS = 8000;
const MAX_FAILURES = 3;

const asked = new Map<string, { enabled: boolean, at: number, failures: number }>();

// The component's own "Enabled" switch (the first setting; found by name first), same as the HUD editor's popover does.
const enabledOf = (cfg: any) => cfg && Array.isArray(cfg.value)
    ? cfg.value.find((x: any) => x && typeof x.name === "string" && x.name.toLowerCase() === "enabled" && "value" in x) ?? cfg.value[0]
    : null;

async function tell(id: string, enabled: boolean): Promise<void> {
    const cfg: any = await getComponentSettings(id);
    const sw = enabledOf(cfg);

    if (!sw || sw.value === enabled) {
        return;
    }

    sw.value = enabled;
    // without the alignment, like the popover: the position the client has must not be overwritten with an older one
    cfg.value = cfg.value.filter((x: any) => x.name !== "Alignment");
    await setComponentSettings(id, cfg);
}

// Where the client has been told each component is (key -> the position last sent, when, how often).
const askedPosition = new Map<string, { sig: string, at: number, tries: number }>();
const MAX_POSITION_TRIES = 3;

/**
 * The client places everything IT draws by ITS OWN copy of a component's position: above all the item icons of the vanilla hotbar (TWEAK_HOTBAR,
 * they are drawn natively and moved onto the theme's slots), also the vanilla parts the Effects / Scoreboard components stand in for. The theme
 * draws the position it keeps itself (positions.ts: dragged positions and the frozen layout, put over whatever list the client gave), and the
 * two can differ: a dev-server / temporary theme has nothing kept by the client (it sends its defaults again), and a save that did not reach the
 * client leaves it behind. The glass dock was then drawn at one place and the item icons at another (the hotbar's icons sat a slot too low).
 * So every list that comes in is compared with the position the theme draws, and a component whose position differs is told the theme's one.
 */
function syncPositionsToClient(list: HudComponent[], frozen: FrozenLayout, stored: StoredPositions): void {
    const now = performance.now();
    const keys = componentKeys(list);
    const drawn = applyLayout(list, {positions: stored, frozen});

    drawn.forEach((c, i) => {
        const have: Alignment | undefined = list[i].settings?.alignment;
        const want: Alignment | undefined = c.settings?.alignment;

        if (!have || !want || sameAlignment(have, want)) {
            return;
        }

        const key = keys[i];
        const sig = JSON.stringify([want.horizontalAlignment, want.verticalAlignment, Math.round(want.horizontalOffset), Math.round(want.verticalOffset)]);
        const before = askedPosition.get(key);

        if (before && before.sig === sig && (before.tries >= MAX_POSITION_TRIES || now - before.at < RETRY_AFTER_MS)) {
            return;
        }

        const entry = {sig, at: now, tries: before?.sig === sig ? before.tries + 1 : 1};
        askedPosition.set(key, entry);

        setComponentAlignment(list[i].id, {...want}).catch(e => {
            entry.at = -Infinity; // a failed try may be repeated at once
            console.warn(`[Hud] could not tell the client where ${key} is (try ${entry.tries})`, e);

            if (entry.tries < MAX_POSITION_TRIES) {
                setTimeout(reloadHud, 1500 * entry.tries);
            }
        });
    });
}

export function syncClientToLayout(list: HudComponent[], frozen: FrozenLayout = get(frozenLayout), stored: StoredPositions = get(positions)): void {
    syncPositionsToClient(list, frozen, stored);

    const now = performance.now();

    // The component the user is adding right now: the client switches it ON, and until the layout has taken that over (Hud.svelte) it
    // must not be told to switch it OFF again, or the add is undone before it shows.
    const adding = currentAdd()?.name;

    for (const {key, id, enabled} of clientMismatches(list, frozen)) {
        if (adding !== undefined && !enabled && nameOfKey(key) === adding) {
            continue;
        }

        const before = asked.get(key);

        if (before && before.enabled === enabled && (before.failures >= MAX_FAILURES || now - before.at < RETRY_AFTER_MS)) {
            continue;
        }

        const entry = {enabled, at: now, failures: before?.enabled === enabled ? before.failures : 0};
        asked.set(key, entry);

        tell(id, enabled).catch(e => {
            entry.failures++;
            entry.at = -Infinity; // a failed try may be repeated at once
            console.warn(`[Hud] could not tell the client that ${key} is ${enabled ? "on" : "off"} (try ${entry.failures})`, e);

            // the id may be an old one (the client hands out new ones): read the list again, that checks it again with the new ids
            if (entry.failures < MAX_FAILURES) {
                setTimeout(reloadHud, 1500 * entry.failures);
            }
        });
    }
}
