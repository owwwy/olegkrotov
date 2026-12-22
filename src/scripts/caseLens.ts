import { leftArc } from './leftArc';

// Warp the clipped viewport, not the full (potentially very tall) gallery.
export function setupCaseLens(viewport: HTMLElement, signal: AbortSignal) {
	const map = document.querySelector<SVGFEImageElement>('#case-lens-map');
	const warp = document.querySelector<SVGFEDisplacementMapElement>('#case-lens-warp');
	const canvas = document.createElement('canvas');
	const ctx = canvas.getContext('2d');
	if (!map || !warp || !ctx) return () => {};
	const reduced = matchMedia('(prefers-reduced-motion: reduce)');
	// The lens samples inside the image, so its original CSS border disappears.
	// Clip the pixels and stroke the exact same curve outside the filter.
	const outline = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
	const edge = document.createElementNS(outline.namespaceURI!, 'path');
	outline.setAttribute('aria-hidden', 'true');
	outline.style.cssText = 'grid-area:1 / -2;width:100%;height:100%;min-height:0;min-width:0;pointer-events:none;z-index:1;overflow:visible';
	edge.setAttribute('fill', 'none');
	edge.setAttribute('stroke', '#19191c');
	outline.append(edge);
	viewport.style.gridArea = '1 / -2';
	viewport.after(outline);
	viewport.classList.add('has-case-frames');
	const content = viewport.querySelector<HTMLElement>('[data-case-content]')!;

	function bendFrame(amount: number) {
		const w = viewport.offsetWidth - .5;
		const h = viewport.offsetHeight - .5;
		const points = leftArc(amount, tilt, innerWidth);
		const left = (y: number) => {
			const index = Math.max(0, Math.min(1, y / h)) * (points.length - 1);
			const i = Math.min(points.length - 2, Math.floor(index));
			return .5 + points[i].inset + (points[i + 1].inset - points[i].inset) * (index - i);
		};
		const paths: string[] = [];
		const origin = content.getBoundingClientRect().top + viewport.scrollTop;
		for (const section of content.children) {
			const rect = section.getBoundingClientRect();
			const y = Math.max(.5, rect.top - origin + .5);
			const end = Math.min(h, rect.bottom - origin - .5);
			if (end <= y) continue;
			const r = Math.min(3, (end - y) / 2);
			const top = left(y + r), bottom = left(end - r);
			paths.push([
				'M', top + r, y, 'H', w - r, 'Q', w, y, w, y + r,
				'V', end - r, 'Q', w, end, w - r, end, 'H', bottom + r,
				'Q', bottom, end, bottom, end - r,
				...points.filter(p => p.progress * h > y + r && p.progress * h < end - r)
					.reverse().map(p => 'L ' + (.5 + p.inset) + ' ' + p.progress * h),
				'L', top, y + r, 'Q', top, y, top + r, y, 'Z',
			].join(' '));
		}
		const path = paths.join(' ');
		if (amount && path) viewport.style.clipPath = 'path("' + path + '")';
		else viewport.style.removeProperty('clip-path');
		edge.setAttribute('d', path);
		edge.setAttribute('stroke-opacity', String(.12 + .14 * amount));
	}
	let width = 0;
	let frame = 0;
	let previous = 0;
	let lastInput = 0;
	let target = 0;
	let strength = 0;
	let direction = 1;
	let tilt = 1;

	// Keep the rim anchored and push the strongest bend into the image.
	function resize() {
		width = viewport.clientWidth;
		if (!width) return;
		const aspect = viewport.clientHeight / width;
		canvas.width = 256;
		canvas.height = Math.max(1, Math.round(256 * aspect));
		const pixels = ctx!.createImageData(canvas.width, canvas.height);
		for (let y = 0; y < canvas.height; y++) {
			for (let x = 0; x < canvas.width; x++) {
				const u = x / (canvas.width - 1);
				const v = (y + .5) / canvas.height;
				const t = Math.max(0, (u - .06) / .84);
				const falloff = t >= 1 ? 0 : (1 - t) ** 2 * (.5 + 4.5 * t);
				const i = (y * canvas.width + x) * 4;
				pixels.data[i] = 127.5 - 125 * falloff * Math.sin(Math.PI * v);
				pixels.data[i + 1] = 128;
				pixels.data[i + 3] = 255;
			}
		}
		ctx!.putImageData(pixels, 0, 0);
		map!.setAttribute('href', canvas.toDataURL());
	}

	function clear() {
		cancelAnimationFrame(frame);
		frame = strength = target = 0;
		viewport.style.removeProperty('filter');
		bendFrame(0);
	}
	function tick(now: number) {
		if (reduced.matches || document.documentElement.classList.contains('case-leaving')) return clear();
		if (now - lastInput > 48) target = 0;
		const dt = Math.max(0, Math.min(64, now - previous));
		previous = now;
		strength += (target - strength) * (1 - Math.exp(-dt / (target > strength ? 85 : 120)));
		tilt += (direction - tilt) * (1 - Math.exp(-dt / 85));
		const scale = strength * innerWidth * .128;
		if (!target && scale < .5) return clear();
		bendFrame(strength);
		warp!.setAttribute('scale', scale.toFixed(2));
		viewport.style.filter = 'url(#case-lens)';
		frame = requestAnimationFrame(tick);
	}
	resize();
	const observer = new ResizeObserver(() => bendFrame(strength));
	observer.observe(viewport);
	observer.observe(content);
	viewport.addEventListener('scroll', () => {
		if (!frame) bendFrame(0);
	}, { signal, passive: true });
	window.addEventListener('resize', resize, { signal });
	signal.addEventListener('abort', () => {
		clear();
		observer.disconnect();
		viewport.classList.remove('has-case-frames');
		outline.remove();
		viewport.style.removeProperty('grid-area');
	}, { once: true });
	return (velocity: number) => {
		if (reduced.matches || signal.aborted) return;
		target = Math.min(1, Math.abs(velocity) / 85);
		if (velocity) direction = Math.sign(velocity);
		if (!frame) tilt = direction;
		lastInput = performance.now();
		if (!frame && target > .005) {
			previous = lastInput;
			frame = requestAnimationFrame(tick);
		}
	};
}
