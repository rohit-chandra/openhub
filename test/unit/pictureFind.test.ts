import { describe, expect, it } from 'vitest';
import { passwordShaped, secretsIn, unreadLabel } from '../../src/pictures/find';
import type { Word } from '../../src/pictures/find';

/** One line of a picture: words with how sure the reader was of each, as it really reports them. */
const line = (...words: [string, number][]): Word[] => words.map(([text, sure], i) => ({ text, sure, line: 1, x: i * 100, y: 10, w: text.length * 9, h: 20 }));

describe('secrets among the words of a picture', () => {
  it('finds a password behind a label in a script the reader cannot read', () => {
    // Read from real pictures: Пароль, 密码, パスワード, पासवर्ड, كلمة السر.
    for (const label of [[['Maponb:', 24]], [['Zh:', 0]], [['NXT', 45], ['—', 46], ['Rk:', 37]], [['grads;', 29]], [['sora)!', 0], ['dels:', 46]]] as [string, number][][]) {
      const found = secretsIn(line(...label, ['Copper#4821', 91]), {});
      expect(found.map((f) => f.kind), label.join()).toEqual(['password']);
      expect(found[0].box.x).toBeCloseTo(label.length * 100, 0);
    }
  });

  it('reads the Russian label also when the reader is sure of its wrong letters', () => {
    expect(secretsIn(line(['Maponb', 86], ['Copper#4821', 91]), {})).toHaveLength(1);
  });

  it('looks on the other side of the label too, as in Arabic and Hebrew', () => {
    const [f] = secretsIn(line(['LemonMaple80!', 85], ['sorall', 0], ['dels', 43]), {});
    expect(f).toMatchObject({ kind: 'password', box: { x: 0 } });
  });

  it('needs a label it could not read: ordinary lines are left alone', () => {
    expect(secretsIn(line(['Copper#4821', 91]), {})).toEqual([]);
    expect(secretsIn(line(['City', 96], ['Copper#4821', 91]), {})).toEqual([]);
    expect(unreadLabel([])).toBe(false);
  });

  it('takes no name, version, date, address, path, ticket, size or color for a password', () => {
    const plain = ['db.internal', 'v2.14.3-beta1', '2026-12-25T14:03:11Z', 'Rohit.K@example.com', 'https://Example.com/a?b=C1', 'C:\\Users\\Anna\\A1.txt', '/srv/App-01/log.txt', 'iPhone15,3', 'Galaxy-S24-Ultra', '$1,299.00', 'INV-2026-00412', 'EC2-T3.Medium', 'Claude-Opus-5.6', '#FF9F1C', '1920x1080@60Hz', 'OrderService2', 'getUserById2', 'Flight-LH454', 'openhub#505', 'Issue#1234', 'left-pad@1.3.0', '@rohit2026x', '12345678', '+491701234567'];
    for (const v of plain) {
      expect(passwordShaped(v), v).toBe(false);
      expect(secretsIn(line(['Rk:', 20], [v, 91]), {}), v).toEqual([]);
    }
  });

  it('knows the usual shapes of a password', () => {
    for (const v of ['Copper#4821', 'River!7305kd', 'P@ssfalcon94', 't7Rw#q92LmX4', 'LemonMaple80!', 'vph8w3Ld2LAr']) expect(passwordShaped(v), v).toBe(true);
  });
});
