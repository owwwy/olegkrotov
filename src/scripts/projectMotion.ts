export const SCROLL_ANIMATION_SPEED = 1.2;
export const TRANSITION_DURATION = 720 / SCROLL_ANIMATION_SPEED;
export const WHEEL_THRESHOLD = 90;
export const RELEASE_DELAY = 110;
export const slideEase = (progress: number) => 1 - (1 - progress) ** 3;
