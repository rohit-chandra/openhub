import { describe, expect, it } from 'vitest';
import { checkText } from '../../src/shared/secretCheck';
import { checkOutput } from '../../src/shared/secretOutput';

// Values are put together at run time, so that no scanner takes them for a leak.
const P = ['Copper', '7592'].join('#');
const Q = 'sunset' + '5450';
const KEY = 'k7Qm2XvB9tLr' + '4WzN8cYd3HsP';
const deep = (t: string) => checkText(t, { deep: true });

/** Whether `value` is wholly inside what was found. */
const caught = (text: string, value: string) => {
  const at = text.indexOf(value);
  return deep(text).some((m) => m.start <= at && m.end >= at + value.length);
};

describe('what the user sends: passwords without a shape of their own', () => {
  it.each([
    ['mysql', `mysql -h db -u root -p${Q} fails`, Q],
    ['curl', `curl -s -u admin:${P} https://api.example.com/v1`, P],
    ['sshpass', `sshpass -p '${P}' ssh me@host`, P],
    ['a flag', `deploy --env prod --password ${P} --force`, P],
    ['PGPASSWORD', `PGPASSWORD=${P} psql -h db`, P],
    ['.pgpass', `db.internal:5432:main:app:${P}`, P],
    ['PHP', `define('DB_PASSWORD', '${P}');`, P],
    ['web.config', `<add key="SmtpPassword" value="${P}" />`, P],
    ['XML', `<password>${P}</password>`, P],
    ['Terraform', `variable "db_password" {\n  default = "${P}"\n}`, P],
    ['SQL', `CREATE USER app IDENTIFIED BY '${P}';`, P],
    ['PowerShell', `ConvertTo-SecureString "${P}" -AsPlainText -Force`, P],
    ['net use', `net use Z: \\\\srv\\share /user:corp\\me ${P}`, P],
    ['htpasswd', `htpasswd -b .htpasswd admin ${Q}`, Q],
    ['zip', `unzip -P ${P} backup.zip`, P],
    ['Wi-Fi code', `WIFI:S:Home;T:WPA;P:${Q};;`, Q],
    ['Markdown', `**Password:** ${P}`, P],
    ['a typing mistake', `the pasword is ${P}`, P],
    ['another language', `das Passwort ist ${P}`, P],
    ['after the value', `${P} is the password for the test account`, P],
    ['a table', `| user | password |\n|---|---|\n| admin | ${P} |`, P],
    ['a CSV', `name,password\nadmin,${P}\n`, P],
    ['user / password', `log in as admin / ${P}`, P],
    ['a line break in it', `the key is ${KEY.slice(0, 14)}\n${KEY.slice(14)}`, `${KEY.slice(0, 14)}\n${KEY.slice(14)}`],
    ['invisible letters', `token: ${KEY.slice(0, 9)}\u200b${KEY.slice(9)}`, `${KEY.slice(0, 9)}\u200b${KEY.slice(9)}`],
    ['base64', `auth ${Buffer.from(`password=${P}`).toString('base64')} here`, Buffer.from(`password=${P}`).toString('base64')],
  ])('%s', (_, text, value) => expect(caught(text, value)).toBe(true));

  it.each([
    'mysql -u root -p mydb', 'curl -u "$USER:$PASS" https://x.dev', 'define("DB_HOST", "localhost");', '<password>${env.PASS}</password>', 'docker run -p 8080:80 nginx', 'the password is wrong when I sign in with two factors',
    'ALTER ROLE app WITH PASSWORD :pw;', '| name | password |\n|---|---|\n| admin | hidden |', 'log in as admin / viewer', 'set the password field to required', 'git log -p --stat', 'pw-chromium is installed', 'const passwordInput2 = form.password2', 'psql -p 5432 -U app', 'unzip backup.zip -d out',
  ])('leaves alone: %s', (text) => expect(deep(text).map((m) => m.value)).toEqual([]));

  it('what an agent reads is not looked at this way: a wrong mask would damage its work', () => {
    expect(checkOutput(`mysql -u root -p${Q}`, { key: 'k', deep: true })).toEqual([]);
  });

  it('is quick on text made to be slow', () => {
    // Not a number of seconds: GitHub's Macs take from 1 to 6 times as long for the same. A pattern
    // that goes over the text again for each of its parts takes 16 times as long for four times the text.
    const quickest = (t: string) =>
      Math.min(...[1, 2].map(() => {
        const from = performance.now();
        deep(t);
        return performance.now() - from;
      }));
    const slow: [string, number][] = [['a', 3e5], ['mysql ', 5e4], [' --pass', 4e4], ['a:1:', 7e4], ['user: a / ', 3e4], ['a,b\n', 7e4], ['password|a\n', 2e4], ['abc ', 7e4], ['QUJD', 7e4], ['"password" { ', 2e4]];
    for (const [part, times] of slow) {
      const text = (n: number) => (part === 'abc ' ? 'seed: ' : '') + part.repeat(n);
      let [short, long] = [quickest(text(times / 4)), quickest(text(times))];
      // A busy machine can hold up one of the two; a pattern that is too slow stays too slow.
      for (let i = 0; i < 4 && long >= 9 * short + 100; i++) [short, long] = [quickest(text(times / 4)), quickest(text(times))];
      expect(long, `${part}: ${short.toFixed(0)} ms, and ${long.toFixed(0)} ms for four times the text`).toBeLessThan(9 * short + 100);
    }
  }, 180_000);
});
