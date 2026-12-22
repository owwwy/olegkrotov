// Shared by the carousel and case viewport. Direction tilts the arc vertically.
export function leftArc(strength: number, direction: number, width: number) {
	const profile = Array.from({ length: 13 }, (_, index) => {
		const progress = index / 12;
		const tilt = .5 + direction * (progress - .5);
		return { progress, depth: 2 + tilt * 12 + Math.sin(progress * Math.PI) * 40 };
	});
	const peak = Math.max(...profile.map(point => point.depth));
	return profile.map(({ progress, depth }) => ({
		progress, inset: strength * width * .032 * depth / peak,
	}));
}
