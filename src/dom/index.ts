import { controller, type Typesetter, type TypesetterOptions } from './controller.ts';
import { browserLayout } from './layout.ts';

export type { Inspection, Typesetter, TypesetterOptions } from './controller.ts';
export type { SkipReason } from './read.ts';

export function createTypesetter(options: TypesetterOptions = {}): Typesetter {
	return controller(options, browserLayout());
}
