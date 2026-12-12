/**
 * Puts the cursor in a date field that was just added to the page, ready for typing.
 *
 * In the app's WebKit, a date field focused in the same frame it appears has no day, month and
 * year parts yet: it shows the focus ring, but the first keys typed are lost. Two frames later
 * the parts exist and focus lands on the first one, as when the editor tabs into the field.
 */
export function focusDate(id: string): void {
	requestAnimationFrame(() => {
		requestAnimationFrame(() => document.getElementById(id)?.focus());
	});
}
