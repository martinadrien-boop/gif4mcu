export type RGB = [number, number, number];
export interface Frame { rgba: Uint8ClampedArray; /** milliseconds */ delay: number; }
export interface Animation { width: number; height: number; frames: Frame[]; }
export interface Crop { x: number; y: number; w: number; h: number; }
export type Fit = "cover" | "contain" | "fill";

export function decode(input: Uint8Array | ArrayBuffer, options?: { maxPixels?: number }): Animation & { sourceFrames: number };
export function encode(frames: Frame[], width: number, height: number, options?: { colors?: number; background?: RGB; loop?: boolean }): Uint8Array;
export function resize(anim: Animation, options: { width: number; height: number; fit?: Fit; background?: RGB; crop?: Crop }): Animation;
export function roundCorners(anim: Animation, radius: number, background?: RGB): Animation;
export function dropFrames(frames: Frame[], k: number): Frame[];

export interface FitOptions {
  width: number; height: number; fit?: Fit; radius?: number; background?: RGB;
  maxBytes?: number; maxFrames?: number; colors?: number; onProgress?: (step: string) => void;
}
export interface FitResult { bytes: Uint8Array; width: number; height: number; frames: number; colors: number; frameStep: number; fits: boolean; }
export function fitToScreen(input: Uint8Array | ArrayBuffer | Animation, options: FitOptions): Promise<FitResult>;

export function toCHeader(bytes: Uint8Array, name?: string, info?: { width?: number; height?: number; comment?: string }): string;

export interface Display { id: string; name: string; width: number; height: number; round?: boolean; }
export const DISPLAYS: Display[];
