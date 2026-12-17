/**
 * The most used passwords of public leak statistics with 10 or more characters (shorter ones fail the length rule), plus
 * patterns below. Compared after lower-casing. This is a floor, not a breach database.
 */
const COMMON = `
1234567890 12345678910 123456789a 1q2w3e4r5t 1qaz2wsx3edc qwertyuiop qwerty1234 qwerty12345 password123 password1234
password12 passw0rd123 p@ssw0rd123 p@ssword123 iloveyou123 iloveyou12 welcome123 welcome1234 letmein123 admin12345
administrator changeme123 football123 baseball123 basketball superman123 princess123 sunshine123 michael123 jordan2323
charlie123 ashley1234 jennifer123 liverpool1 liverpool123 manchester chelsea123 arsenal123 pokemon123 minecraft123
starwars123 computer123 internet123 qazwsxedcrfv zaq12wsxcde3 zxcvbnm123 asdfghjkl1 asdfghjkl123 1234qwerasdf
qwer1234asdf abcd1234efgh abc1234567 a1b2c3d4e5 a123456789 q1w2e3r4t5 q1w2e3r4t5y6 0987654321 9876543210 1122334455
1111111111 0000000000 1212121212 123123123123 1231231234 1029384756 147258369a 159753456852 5201314520 woaini1314520
parolparol parol12345 parol123456 qwertyuiop123 ytrewq4321 zxcvbnmasd samsung123 google1234 facebook123 instagram123
whatsapp123 telegram123 dragon1234 monkey1234 shadow1234 master1234 trustno1234 hello12345 helloworld helloworld1
whatever123 loveme1234 mylove1234 iloveyou1234 babygirl123 lovelove12 bismillah1 bismillah123 alhamdulillah
qwerty123456 password2024 password2025 password2026 summer2025! winter2025! spring2026! autumn2026!
`;
const LIST: ReadonlySet<string> = new Set(COMMON.split(/\s+/).filter(Boolean));

const KEY_ROWS = [
  'qwertyuiop',
  'asdfghjkl',
  'zxcvbnm',
  'йцукенгшщзхъ',
  'фывапролджэ',
  'ячсмитьбю',
  '1234567890',
];

/** Too easy to guess whatever its length. */
export function isCommonPassword(password: string): boolean {
  const value = password.toLowerCase().normalize('NFKC');
  const bare = value.replace(/[^\p{L}\p{N}]/gu, '');
  if (LIST.has(value) || LIST.has(bare)) return true;
  // One or two different characters, a repeated block, or one run on the keyboard.
  if (new Set(value).size <= 2) return true;
  if (/^(.{1,5})\1+$/u.test(value)) return true;
  const reversed = [...value].reverse().join('');
  if (KEY_ROWS.some((row) => `${row}${row}`.includes(value) || `${row}${row}`.includes(reversed)))
    return true;
  // The same words with a year or a short number behind them.
  const stem = bare.replace(/\d{1,4}$/, '');
  return [
    'password',
    'passw0rd',
    'qwerty',
    'letmein',
    'welcome',
    'iloveyou',
    'admin',
    'parol',
    'пароль',
  ].includes(stem);
}
