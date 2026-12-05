/** What the editor needs from MainMenu. Getters, because the elements only exist after mount. */
export interface EditorHost {
	stage(): HTMLElement;
	scr(): HTMLElement;
	dock(): HTMLElement;
	/** the clock text and the date text */
	tm(): HTMLElement;
	/** true when the pointer landed on the bare wallpaper (so a long press may open the editor) */
	isWallpaper(t: EventTarget | null): boolean;
	/** stage rect: re-measure before converting client px -> stage units */
	sr(): { left: number; top: number; s: number };
	measure(): void;
	dockEditing(): boolean;
	/** how far the dock must slide down to be fully off screen (grows with the dock size) */
	dockSlide(): number;
	anyOpen(): boolean;
	toast(t: string): void;
	/** the whole page in stage units (the stage is 16:9 and scaled to fit, so in any other window shape one side is bigger than 1366 / 768) */
	page(): { w: number; h: number };
	/** let the stage show room left and right of itself (a wider window leaves bars there) while a screen that fills the whole page is on */
	wide(on: boolean): void;
}
