import { mobileOrder, projects } from '../data/projects';

function nextProject(current: string, mobile: boolean) {
	const slugs = projects.filter(p => p.gallery?.length).map(p => p.slug);
	let order = mobile ? mobileOrder.filter(slug => slugs.includes(slug)) : [...slugs];
	if (!mobile) {
		try {
			const stored = JSON.parse(sessionStorage.getItem('desktop-project-order') ?? '[]');
			if (Array.isArray(stored) && stored.length === slugs.length && slugs.every(s => stored.includes('/' + s))) {
				order = stored.map(path => path.slice(1));
			}
		} catch {}
	}
	for (const slug of slugs) if (!order.includes(slug)) order.push(slug);
	return order[(order.indexOf(current) + 1) % order.length];
}

export function setupCasePull(page: HTMLElement, viewport: HTMLElement, signal: AbortSignal, remount: () => void) {
	const mobile = matchMedia('(max-width: 767px)').matches;
	const slug = nextProject(page.dataset.slug!, mobile);
	if (!slug || slug === page.dataset.slug) return;
	const path = '/' + slug;
	const scroller = mobile ? document.documentElement : viewport;
	const outgoing = mobile ? viewport : page;
	const reduced = matchMedia('(prefers-reduced-motion: reduce)');
	const remaining = () => scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
	let incoming: HTMLElement | null = null;
	let source: Document | null = null;
	let loading = false;
	let ready = false;
	let committed = false;
	let pull = 0;
	let timer = 0;
	let bottomSince = Infinity;
	let lastWheel = -Infinity;
	let lastDelta = 0;
	let wheelArmed = false;
	const threshold = 300;
	const leaving = () => signal.aborted || document.documentElement.classList.contains('case-leaving');

	async function prepare() {
		if (loading || leaving()) return;
		loading = true;
		try {
			const response = await fetch(path + '/', { signal });
			if (!response.ok) throw Error('Case unavailable');
			const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
			const next = doc.querySelector<HTMLElement>('main.case-page');
			if (leaving()) return;
			if (!next || next.dataset.slug !== slug) throw Error('Unexpected case');
			source = doc;
			next.inert = true;
			next.classList.add('case-preview', 'case-pulling');
			if (mobile) next.querySelector('.case-header__close')?.replaceChildren('Назад');
			const images = [...next.querySelectorAll<HTMLImageElement>('[data-case-content] img')].slice(0, 3);
			images.forEach(img => img.loading = 'eager');
			document.body.append(next);
			void next.offsetHeight;
			incoming = next;
			await Promise.allSettled(images.map(img => img.decode()));
			ready = true;
		} catch {
			loading = false;
		}
	}

	function observeEnd() {
		if (committed) return;
		const distance = remaining();
		if (distance < scroller.clientHeight * 1.5) void prepare();
		if (distance > 2) {
			bottomSince = Infinity;
			wheelArmed = false;
			if (pull) reset();
		} else if (bottomSince === Infinity) bottomSince = performance.now();
	}
	(mobile ? window : viewport).addEventListener('scroll', observeEnd, { passive: true, signal });
	window.addEventListener('resize', observeEnd, { passive: true, signal });

	function move(offset: number, duration: number, easing = 'cubic-bezier(.22,1,.36,1)') {
		if (!incoming || reduced.matches) return;
		for (const el of [outgoing, incoming]) {
			el.style.transition = 'translate ' + duration + 'ms ' + easing;
		}
		outgoing.style.translate = '0 ' + -offset + 'px';
		incoming.style.translate = '0 calc(100% - ' + offset + 'px)';
	}

	function reset() {
		clearTimeout(timer);
		pull = 0;
		move(0, 350);
	}

	async function commit() {
		if (!incoming || !source || committed) return;
		committed = true;
		clearTimeout(timer);
		move(incoming.getBoundingClientRect().height, 480, 'cubic-bezier(.23,.88,.25,1)');
		await Promise.allSettled(incoming.getAnimations().map(animation => animation.finished));
		if (leaving()) return;
		const metadata = 'title,meta[name="description"],meta[property^="og:"],meta[name^="twitter:"],link[rel="canonical"],link[rel="alternate"],script[type="application/ld+json"]';
		document.head.querySelectorAll(metadata).forEach(node => node.remove());
		document.head.append(...source.head.querySelectorAll(metadata));
		history.replaceState(history.state, '', path);
		page.replaceWith(incoming);
		incoming.inert = false;
		incoming.classList.remove('case-preview');
		incoming.style.removeProperty('translate');
		incoming.style.removeProperty('transition');
		window.scrollTo(0, 0);
		// Commit the headerless layout before revealing the header in its final position.
		void incoming.offsetHeight;
		incoming.classList.remove('case-pulling');
		remount();
	}

	function advance(delta: number, touch = false) {
		if (!ready || !incoming || leaving() || remaining() > 2 || delta <= 0) return;
		pull = Math.min(threshold, pull + delta);
		const extent = Math.min(210, innerHeight * .24);
		const resistance = (1 - Math.exp(-2 * pull / threshold)) / (1 - Math.exp(-2));
		move(extent * resistance, 155);
		clearTimeout(timer);
		if (pull >= threshold) void commit();
		else if (!touch) timer = window.setTimeout(reset, 240);
	}

	window.addEventListener('wheel', event => {
		if (event.ctrlKey || leaving() || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
		if (committed) {
			event.stopImmediatePropagation();
			return event.preventDefault();
		}
		const now = performance.now();
		const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1);
		const fresh = now - lastWheel > 105 || delta > Math.max(5, lastDelta * 1.4);
		lastWheel = now;
		lastDelta = delta;
		if (event.deltaY < 0 && pull) reset();
		if (remaining() > 2 || delta <= 0) return;
		observeEnd();
		if (fresh || (delta >= 80 && now - bottomSince > 140)) wheelArmed = true;
		if (!wheelArmed || !ready) return;
		event.preventDefault();
		event.stopImmediatePropagation();
		advance(Math.min(110, delta));
	}, { signal, passive: false, capture: true });

	let touchY = 0;
	let armed = false;
	window.addEventListener('touchstart', event => {
		armed = event.touches.length === 1 && remaining() <= 2;
		touchY = event.touches[0].clientY;
		if (armed) observeEnd();
	}, { signal, passive: true });
	window.addEventListener('touchmove', event => {
		if (committed) {
			event.stopImmediatePropagation();
			return event.preventDefault();
		}
		if (!armed || event.touches.length !== 1) return;
		const y = event.touches[0].clientY;
		const delta = touchY - y;
		touchY = y;
		if (delta < 0) {
			armed = false;
			reset();
		} else if (delta > 0) {
			event.preventDefault();
			event.stopImmediatePropagation();
			advance(delta * 1.8, true);
		}
	}, { signal, passive: false, capture: true });
	const release = () => {
		armed = false;
		if (!committed && pull) reset();
	};
	window.addEventListener('touchend', release, { signal });
	window.addEventListener('touchcancel', release, { signal });
	signal.addEventListener('abort', () => clearTimeout(timer));
}
