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

const metadata = 'title,meta[name="description"],meta[property^="og:"],meta[name^="twitter:"],link[rel="canonical"],link[rel="alternate"],script[type="application/ld+json"]';

export function setupCaseFeed(
	page: HTMLElement, viewport: HTMLElement, content: HTMLElement, signal: AbortSignal,
	register: (gallery: HTMLElement) => void, activate: (gallery: HTMLElement) => void,
) {
	const mobile = matchMedia('(max-width: 767px)').matches;
	const first = content.querySelector<HTMLElement>('[data-gallery]')!;
	const strip = page.querySelector<HTMLElement>('[data-case-minimap-strip]')!;
	const map = strip.closest<HTMLElement>('.case-minimap')!;
	const reduced = matchMedia('(prefers-reduced-motion: reduce)');
	let outgoing: HTMLElement | undefined;
	let slide: Animation | undefined;
	function slideMap(direction: number) {
		const start = map.getBoundingClientRect().top;
		const from = outgoing?.getBoundingClientRect().top;
		slide?.cancel();
		outgoing?.remove();
		outgoing = undefined;
		if (!map.offsetHeight || reduced.matches) return;

		// Freeze the old strip, shades and viewport marker together before replacing them.
		const previous = map.cloneNode(true) as HTMLElement;
		previous.style.cssText = 'position:absolute;inset:0;pointer-events:none;--case-content-background:' +
			getComputedStyle(map).getPropertyValue('--case-content-background');
		map.after(previous);
		outgoing = previous;
		const top = map.getBoundingClientRect().top;
		const travel = direction * (map.offsetHeight + 40);
		// Both maps travel together. Shorten the motion when reversing mid-flight.
		const distance = from === undefined ? travel : from - top;
		const duration = 300 + 350 * Math.min(1, Math.abs(distance / travel));
		const overshoot = Math.sign(distance) * Math.min(14, Math.abs(distance) * .018);
		const glide = (element: HTMLElement, y: number) => element.animate([
			{ transform: 'translateY(' + y + 'px)', easing: 'cubic-bezier(.42,0,.2,1)' },
			{ transform: 'translateY(' + (y - distance - overshoot) + 'px)', offset: .76,
				easing: 'cubic-bezier(.3,0,.27,1)' },
			{ transform: 'translateY(' + (y - distance) + 'px)' },
		], { duration });
		const exit = glide(previous, start - top);
		slide = glide(map, distance);
		exit.onfinish = () => {
			previous.remove();
			if (outgoing === previous) outgoing = undefined;
		};
	}
	const meta = page.querySelector<HTMLElement>('.case-header__meta')!;
	const sections = [first];
	const templates = new Map<string, { head: Element[], header: HTMLElement, thumbnails: HTMLElement, gallery: HTMLElement }>();
	function remember(slug: string, doc: Document) {
		const gallery = doc.querySelector<HTMLElement>('[data-gallery]');
		const header = doc.querySelector<HTMLElement>('.case-header__meta');
		const thumbnails = doc.querySelector<HTMLElement>('[data-case-minimap-strip]');
		if (gallery?.dataset.gallery !== slug || !header || !thumbnails) throw Error('Invalid case: ' + slug);
		templates.set(slug, {
			head: [...doc.head.querySelectorAll(metadata)],
			header: header.cloneNode(true) as HTMLElement,
			thumbnails: thumbnails.cloneNode(true) as HTMLElement,
			gallery: gallery.cloneNode(true) as HTMLElement,
		});
	}
	remember(first.dataset.gallery!, document);
	register(first);
	let active = first;
	let loading = false;
	let retry = 0;
	function select(section: HTMLElement) {
		const slug = section.dataset.gallery!;
		const data = templates.get(slug)!;
		slideMap(section.offsetTop > active.offsetTop ? 1 : -1);
		active = section;
		page.dataset.slug = slug;
		page.classList.toggle('case-page--dark-content', slug === 'podryado');
		// Keep the existing link and its hover/tap handlers.
		const labels = data.header.querySelectorAll<HTMLElement>('[data-case-reveal]');
		meta.querySelectorAll<HTMLElement>('[data-case-reveal]').forEach((label, i) => {
			label.dataset.value = labels[i].dataset.value;
			label.replaceChildren(...Array.from(labels[i].childNodes, n => n.cloneNode(true)));
			if (label instanceof HTMLAnchorElement) label.href = (labels[i] as HTMLAnchorElement).href;
		});
		viewport.setAttribute('aria-label', 'Проект ' + labels[0].dataset.value);
		strip.replaceChildren(...Array.from(data.thumbnails.children, n => n.cloneNode(true)));
		document.head.querySelectorAll(metadata).forEach(node => node.remove());
		document.head.append(...data.head.map(node => node.cloneNode(true)));
		history.replaceState(history.state, '', '/' + slug);
		activate(section);
	}

	async function appendNext() {
		if (loading || signal.aborted) return;
		const slug = nextProject(sections.at(-1)!.dataset.gallery!, mobile);
		loading = true;
		try {
			if (!templates.has(slug)) {
				const response = await fetch('/' + slug + '/', { signal });
				if (!response.ok) throw Error('Case unavailable: ' + slug);
				remember(slug, new DOMParser().parseFromString(await response.text(), 'text/html'));
			}
			if (signal.aborted) return;
			const gallery = templates.get(slug)!.gallery.cloneNode(true) as HTMLElement;
			content.append(gallery);
			sections.push(gallery);
			register(gallery);
			loading = false;
			update();
		} catch (error) {
			if (signal.aborted) return;
			console.warn(error);
			retry = window.setTimeout(() => { loading = false; update(); }, 3000);
		}
	}

	function update() {
		if (signal.aborted || document.documentElement.classList.contains('case-leaving')) return;
		const height = mobile ? innerHeight : viewport.clientHeight;
		const start = mobile ? -content.getBoundingClientRect().top : viewport.scrollTop;
		const middle = start + height / 2;
		const section = sections.findLast(item => item.offsetTop <= middle) ?? first;
		if (section !== active) select(section);
		if (sections.at(-1)!.offsetHeight && content.offsetHeight - start < height * 4) void appendNext();
	}
	(mobile ? window : viewport).addEventListener('scroll', update, { passive: true, signal });
	const resize = new ResizeObserver(update);
	resize.observe(content);
	signal.addEventListener('abort', () => {
		slide?.cancel();
		outgoing?.remove();
		resize.disconnect();
		clearTimeout(retry);
	});
	update();
}
