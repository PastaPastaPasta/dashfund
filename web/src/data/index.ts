import { FIXTURE } from '@/config';
import { fixtureSource } from './fixture';
import { platformSource } from './platform';
import type { DataSource } from './source';

export const source: DataSource = FIXTURE ? fixtureSource : platformSource;
