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
    for (const t of ['a'.repeat(3e5), 'mysql '.repeat(5e4), ' --pass'.repeat(4e4), 'a:1:'.repeat(7e4), 'user: a / '.repeat(3e4), 'a,b\n'.repeat(7e4), 'password|a\n'.repeat(2e4), `seed: ${'abc '.repeat(7e4)}`, 'QUJD'.repeat(7e4), '"password" { '.repeat(2e4)]) {
      const from = performance.now();
      deep(t);
      expect(performance.now() - from, t.slice(0, 12)).toBeLessThan(process.env.CI ? 8000 : 3000);
    }
  }, 60_000);
});
