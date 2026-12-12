import { site } from "./site";
import { staff } from "./staff";
import { student } from "./student";

/** Text for one focus mode bubble: a short name, then two or three plain sentences. */
export type Explanation = { title: string; body: string };

/**
 * Focus mode looks up the `data-explain` value of the element under the pointer here.
 * FocusMode loads this file only when someone turns the mode on.
 */
export const explanations: Record<string, Explanation> = { ...site, ...student, ...staff };
