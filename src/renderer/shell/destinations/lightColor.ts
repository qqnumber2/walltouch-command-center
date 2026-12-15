export interface LightXyColor { x: number; y: number }
export interface WheelColor { h: number; s: number }
export interface LightRgbColor { r: number; g: number; b: number }

const WHITE: LightXyColor = { x: .3127, y: .329 };
const clamp = (value: number) => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
const hue = (value: number) => Number.isFinite(value) ? ((value % 360) + 360) % 360 : 0;

// Value stays at 1: the light's separate brightness control owns luminance.
export function hsvToRgb(color: WheelColor): LightRgbColor {
  const h = hue(color.h) / 60;
  const s = clamp(color.s);
  const channel = (offset: number) => {
    const k = (offset + h) % 6;
    return 1 - s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return { r: channel(5), g: channel(3), b: channel(1) };
}

// sRGB transfer functions and D65 matrices: https://www.w3.org/TR/css-color-4/#color-conversion-code
// Convert the displayed wheel's sRGB, rather than treating it as a wider RGB gamut.
export function hsvToXy(color: WheelColor): LightXyColor {
  const rgb = hsvToRgb(color);
  const linear = (value: number) => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
  const r = linear(rgb.r), g = linear(rgb.g), b = linear(rgb.b);
  const X = (506752 / 1228815) * r + (87881 / 245763) * g + (12673 / 70218) * b;
  const Y = (87098 / 409605) * r + (175762 / 245763) * g + (12673 / 175545) * b;
  const Z = (7918 / 409605) * r + (87881 / 737289) * g + (1001167 / 1053270) * b;
  const sum = X + Y + Z;
  return sum > 0 ? { x: X / sum, y: Y / sum } : { ...WHITE };
}

export function xyToHsv(color: LightXyColor): WheelColor {
  if (!Number.isFinite(color.x) || !Number.isFinite(color.y) || color.x < 0 || color.y <= 0 || color.x + color.y > 1) return { h: 0, s: 0 };
  const X = color.x / color.y, Z = (1 - color.x - color.y) / color.y;
  const channels = [
    (12831 / 3959) * X - 329 / 214 - (1974 / 3959) * Z,
    (-851781 / 878810) * X + 1648619 / 878810 + (36519 / 878810) * Z,
    (705 / 12673) * X - 2585 / 12673 + (705 / 667) * Z
  ].map(value => Math.max(0, value));
  // Normalize in linear light before encoding, preserving chromaticity in gamut.
  const peak = Math.max(...channels);
  if (!Number.isFinite(peak) || peak <= 0) return { h: 0, s: 0 };
  const [r, g, b] = channels.map(value => {
    const linear = value / peak;
    return clamp(linear <= .0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - .055);
  });
  const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
  if (delta < .000001) return { h: 0, s: 0 };
  const sector = max === r ? (g - b) / delta : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return { h: hue(sector * 60), s: clamp(delta / max) };
}

/** Relative to the wheel center; red starts at the top and hue runs clockwise. */
export function wheelPointToHsv(x: number, y: number, radius: number, previousHue: number): WheelColor {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(radius) || radius <= 0) return { h: hue(previousHue), s: 0 };
  const distance = Math.hypot(x, y);
  return { h: distance < .001 ? hue(previousHue) : hue(Math.atan2(x, -y) * 180 / Math.PI), s: clamp(distance / radius) };
}

export function wheelColorCss(color: WheelColor): string {
  const rgb = hsvToRgb(color);
  return `rgb(${Math.round(rgb.r * 255)} ${Math.round(rgb.g * 255)} ${Math.round(rgb.b * 255)})`;
}

/** Full-brightness color swatch; dimming remains a separate light property. */
export function xyToCss(color: LightXyColor): string {
  return wheelColorCss(xyToHsv(color));
}

export function wheelColorName(color: WheelColor): string {
  if (color.s < .04) return "White";
  const names = ["Red", "Orange", "Yellow", "Lime", "Green", "Mint", "Cyan", "Sky blue", "Blue", "Violet", "Magenta", "Pink"];
  return names[Math.round(hue(color.h) / 30) % names.length];
}
