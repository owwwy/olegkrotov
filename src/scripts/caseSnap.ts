import type Lenis from 'lenis';
import type { VirtualScrollData } from 'lenis';
import { RELEASE_DELAY, TRANSITION_DURATION, WHEEL_THRESHOLD, slideEase } from './projectMotion';

export function caseSnap(viewport: HTMLElement, current: () => HTMLElement, signal: AbortSignal) {
	const reduced = matchMedia('(prefers-reduced-motion: reduce)');
	const layout = viewport.parentElement!;
	const page = layout.parentElement!;
	const header = page.querySelector<HTMLElement>('.case-header')!;
	// The header changes viewport height while Lenis is already travelling.
	function finalHeight(down: boolean) {
		const gap = parseFloat(getComputedStyle(page).rowGap);
		const full = layout.offsetHeight + parseFloat(getComputedStyle(layout).marginTop) + gap + header.offsetHeight;
		return Math.round(down ? full : full - gap - header.offsetHeight);
	}
	let direction = 0;
	let pressure = 0;
	let timeout = 0;
	let settling = false;
	let sequence = 0;

	function cancel() {
		clearTimeout(timeout);
		direction = pressure = 0;
		settling = false;
		sequence++;
	}
	signal.addEventListener('abort', cancel);

	function input(scroll: Lenis, { event, deltaY, deltaX }: VirtualScrollData) {
		if (event.type !== 'wheel' || event.ctrlKey || !deltaY || Math.abs(deltaX) > Math.abs(deltaY) || reduced.matches) return true;
		if (settling) {
			event.preventDefault();
			return false;
		}
		const sign = Math.sign(deltaY);
		if (direction && sign !== direction) cancel();
		const section = current();
		const next = (sign > 0 ? section.nextElementSibling : section.previousElementSibling) as HTMLElement | null;
		if (!next && sign < 0) return true;
		const boundary = sign > 0 ? section.offsetTop + section.offsetHeight - finalHeight(true) : section.offsetTop;
		const remaining = Math.max(0, (boundary - scroll.targetScroll) * sign);
		if (remaining >= Math.abs(deltaY)) return true;
		event.preventDefault();
		if (!next) {
			scroll.scrollTo(boundary, { lerp: .16, programmatic: false });
			return false;
		}
		clearTimeout(timeout);
		direction = sign;
		const id = ++sequence;
		// Lenis sends raw wheel input here, not the smoothed deltas of the carousel.
		// Don't count a large flick from far inside the case as a second gesture.
		const excess = Math.abs(deltaY) - remaining;
		pressure += Math.min(excess, Math.abs(scroll.scroll - boundary) > 100 ? 24 : WHEEL_THRESHOLD);
		if (pressure >= WHEEL_THRESHOLD) {
			settling = true;
			const target = sign > 0 ? next.offsetTop : next.offsetTop + next.offsetHeight - finalHeight(false);
			scroll.scrollTo(target, {
				duration: TRANSITION_DURATION / 1000, easing: slideEase,
				onComplete: () => { if (sequence === id) cancel(); },
			});
		} else {
			const pull = 64 * (1 - Math.exp(-pressure / 55));
			scroll.scrollTo(boundary + sign * pull, { lerp: .2, programmatic: false });
			timeout = window.setTimeout(() => {
				scroll.scrollTo(boundary, {
					duration: .26, easing: slideEase,
					onComplete: () => { if (sequence === id) cancel(); },
				});
			}, RELEASE_DELAY);
		}
		return false;
	}
	return { input, cancel, get direction() { return direction; }, get settling() { return settling; } };
}
