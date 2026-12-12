import type { Host, Outcome } from '../../game/journey.ts';
import { SAVE_KEY } from '../../game/journey.ts';

// Explicit local preview only. Never imported into the Creator build or mixed into normal saves.
export function demoHost(scenario: string): Host {
  const key = SAVE_KEY + '.demo';
  const outcome: Outcome = scenario === 'cancel' ? 'cancel' : scenario === 'fail' ? 'failed' : 'complete';
  return {
    read: () => localStorage.getItem(key),
    write: data => localStorage.setItem(key, data),
    demo: true,
    video: (_, done) => {
      const timer = setTimeout(() => done(outcome), scenario === 'late' ? 5000 : 700);
      return () => clearTimeout(timer);
    },
    authorize: async () => scenario === 'deny' ? 'denied' : 'allowed',
    friends: ['轻舟', '江上月', '归雁', '寒山', '江南渡客', '山居'].map((name, i) => ({
      user: 'demo' + i, name, best: { id: 'd' + i, total: i < 3 ? 28000 : 20000 - i * 100, cleared: i < 2 ? 12 : 11 },
    })),
  };
}
