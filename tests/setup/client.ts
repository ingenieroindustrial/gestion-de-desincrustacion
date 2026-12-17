import "fake-indexeddb/auto";
import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vite-plus/test";

afterEach(() => cleanup());
window.scrollTo = () => {};

// jsdom no trae ResizeObserver ni el modo modal de <dialog>.
globalThis.ResizeObserver ??= class {
	observe() {}
	unobserve() {}
	disconnect() {}
};
if (!("showModal" in HTMLDialogElement.prototype) || !HTMLDialogElement.prototype.showModal) {
	Object.assign(HTMLDialogElement.prototype, {
		showModal(this: HTMLDialogElement) {
			this.open = true;
		},
		close(this: HTMLDialogElement) {
			this.open = false;
		},
	});
}
