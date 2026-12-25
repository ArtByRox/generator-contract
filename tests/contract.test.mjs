import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser, openPage } from './helpers.mjs';

let server, browser, context, page, dialogs;

before(async () => { server = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); await server?.close(); });
beforeEach(async () => { ({ context, page, dialogs } = await openPage(browser, server.url)); });
afterEach(async () => { await context.close(); });

const next = (step) => page.click(`#sec-${step} .btn-next`);
const activeStep = () => page.$eval('.section.active', (el) => el.id);
const errorOf = (id) => page.evaluate((i) => document.getElementById('err-' + i)?.textContent ?? null, id);

// Doar cele patru câmpuri obligatorii; oprește la pasul 3, cu valoarea completată.
async function fillRequired({ provider = 'Ana Popescu', client = 'Firma SRL', title = 'Site web', value = '2500' } = {}) {
  await page.fill('#f-nume', provider);
  await page.fill('#c-nume', client);
  await next(1);
  await page.fill('#p-titlu', title);
  await next(2);
  await page.fill('#pl-valoare', value);
}

async function generate() {
  await next(3);
  await page.click('.btn-generate');
  const text = await page.$eval('#contract-doc', (el) => el.innerText);
  const [ro, en] = text.split('SERVICE AGREEMENT');
  return { text, ro, en };
}

test('pasul 1 cere numele prestatorului și al clientului, cu mesaj sub câmp', async () => {
  await next(1);
  assert.equal(await activeStep(), 'sec-1');
  assert.equal(await errorOf('f-nume'), 'Completează numele prestatorului.');
  assert.equal(await errorOf('c-nume'), 'Completează numele clientului.');
  assert.equal(await page.getAttribute('#f-nume', 'aria-invalid'), 'true');
  assert.deepEqual(dialogs, []);
});

test('un nume format doar din spații e tot gol', async () => {
  await page.fill('#f-nume', '   ');
  await page.fill('#c-nume', 'Firma SRL');
  await next(1);
  assert.equal(await activeStep(), 'sec-1');
  assert.equal(await errorOf('f-nume'), 'Completează numele prestatorului.');
  assert.equal(await errorOf('c-nume'), null);
});

test('mesajul dispare când câmpul e completat', async () => {
  await next(1);
  await page.fill('#f-nume', 'Ana Popescu');
  assert.equal(await errorOf('f-nume'), null);
  assert.equal(await page.getAttribute('#f-nume', 'aria-invalid'), null);
});

test('pasul 2 cere titlul proiectului', async () => {
  await page.fill('#f-nume', 'Ana Popescu');
  await page.fill('#c-nume', 'Firma SRL');
  await next(1);
  assert.equal(await activeStep(), 'sec-2');
  await next(2);
  assert.equal(await activeStep(), 'sec-2');
  assert.equal(await errorOf('p-titlu'), 'Completează titlul proiectului.');
});

test('data de predare nu poate fi înaintea datei de început', async () => {
  await page.fill('#f-nume', 'Ana Popescu');
  await page.fill('#c-nume', 'Firma SRL');
  await next(1);
  await page.fill('#p-titlu', 'Site web');
  await page.fill('#p-start', '2026-12-25');
  await page.fill('#p-end', '2026-12-01');
  await next(2);
  assert.equal(await activeStep(), 'sec-2');
  assert.equal(await errorOf('p-end'), 'Data de predare e înaintea datei de început.');
});

for (const value of ['', '0', '-10']) {
  test(`valoarea „${value}" nu e primită`, async () => {
    await fillRequired({ value });
    await next(3);
    assert.equal(await activeStep(), 'sec-3');
    assert.equal(await errorOf('pl-valoare'), 'Scrie valoarea contractului, un număr mai mare ca zero.');
  });
}

test('contractul nu se generează cu formularul gol, nici chemat direct', async () => {
  await page.evaluate(() => genereaza());
  assert.equal(await page.isVisible('#contract-output'), false);
  assert.equal(await activeStep(), 'sec-1');
  assert.equal(await errorOf('f-nume'), 'Completează numele prestatorului.');
});

test('cu doar câmpurile obligatorii, pasul 4 spune ce lipsește și contractul nu are NaN', async () => {
  await fillRequired();
  await next(3);
  assert.equal(await activeStep(), 'sec-4');
  const summary = await page.$eval('#summary', (el) => el.innerText);
  assert.match(summary, /Necompletate/);
  for (const label of ['IBAN', 'adresa clientului', 'termenul de livrare']) assert.ok(summary.includes(label), `${label} în: ${summary}`);
  await page.click('.btn-generate');
  assert.equal(await page.isVisible('#contract-output'), true);
  const text = await page.$eval('#contract-doc', (el) => el.innerText);
  assert.doesNotMatch(text, /NaN|undefined|null/);
  assert.ok(text.includes('Ana Popescu') && text.includes('Firma SRL') && text.includes('Site web') && text.includes('2500 RON'));
});

test('când totul e completat, pasul 4 nu mai spune că lipsește ceva', async () => {
  for (const [id, value] of Object.entries({ 'f-nume': 'Ana Popescu', 'f-cui': '123', 'f-adresa': 'Buzău', 'f-email': 'ana@exemplu.ro',
    'c-nume': 'Firma SRL', 'c-cui': 'RO1', 'c-adresa': 'Cluj', 'c-rep': 'Maria Ionescu' })) await page.fill('#' + id, value);
  await next(1);
  await page.fill('#p-titlu', 'Site web');
  await page.fill('#p-desc', 'Un site de prezentare.');
  await page.fill('#p-end', '2099-01-15');
  await page.fill('#p-revizuiri', '2');
  await next(2);
  await page.fill('#pl-valoare', '2500');
  await page.fill('#pl-iban', 'RO49AAAA1B31007593840000');
  await next(3);
  assert.doesNotMatch(await page.$eval('#summary', (el) => el.innerText), /Necompletate/);
});

test('avans 50%: cele două părți sunt egale și dau împreună valoarea', async () => {
  await fillRequired({ value: '2500' });
  await page.selectOption('#pl-mod', 'avans50');
  const { ro, en } = await generate();
  assert.match(ro, /avans de 1250 RON \(50%\).*restul de 1250 RON/);
  assert.match(en, /deposit of 1250 RON \(50%\).*remaining 1250 RON/);
});

test('avansul și restul dau împreună valoarea și când nu se împarte exact', async () => {
  await fillRequired({ value: '1001' });
  await page.selectOption('#pl-mod', 'avans50');
  assert.match((await generate()).ro, /avans de 500\.5 RON \(50%\).*restul de 500\.5 RON/);
  await page.click('.btn-new');
  await next(1); await next(2);
  await page.fill('#pl-valoare', '999');
  await page.selectOption('#pl-mod', 'avans30');
  assert.match((await generate()).ro, /avans de 299\.7 RON \(30%\).*restul de 699\.3 RON/);
});

test('TVA: cota pornește de la 21% și apare în contract', async () => {
  await fillRequired();
  assert.equal(await page.isVisible('#pl-tva-rate'), false);
  await page.selectOption('#pl-tva', 'da');
  assert.equal(await page.isVisible('#pl-tva-rate'), true);
  assert.equal(await page.inputValue('#pl-tva-rate'), '21');
  const { ro, en } = await generate();
  assert.ok(ro.includes('Prețul include TVA de 21%.'), ro.slice(0, 900));
  assert.ok(en.includes('The price includes 21% VAT.'));
});

test('TVA: cota schimbată apare în contract, cu zecimale scrise ca în fiecare limbă', async () => {
  await fillRequired();
  await page.selectOption('#pl-tva', 'da');
  await page.fill('#pl-tva-rate', '9');
  let { ro, en } = await generate();
  assert.ok(ro.includes('Prețul include TVA de 9%.') && en.includes('The price includes 9% VAT.'));
  await page.click('.btn-new');
  await next(1); await next(2);
  await page.fill('#pl-tva-rate', '8.25');
  ({ ro, en } = await generate());
  assert.ok(ro.includes('TVA de 8,25%.') && en.includes('includes 8.25% VAT.'));
});

test('TVA: cota goală sau în afara 0–100 nu strică contractul', async () => {
  await fillRequired();
  await page.selectOption('#pl-tva', 'da');
  await page.fill('#pl-tva-rate', '');
  assert.ok((await generate()).ro.includes('TVA de 21%.'));
  await page.click('.btn-new');
  await next(1); await next(2);
  await page.fill('#pl-tva-rate', '150');
  assert.ok((await generate()).ro.includes('TVA de 100%.'));
});

test('fără TVA, contractul spune că prețul nu include TVA', async () => {
  await fillRequired();
  assert.ok((await generate()).ro.includes('Prețul nu include TVA'));
});

test('numele cu semne speciale apar literal în contract și în rezumat', async () => {
  await fillRequired({ provider: 'A & B <Design>', client: '"Firma" <b>SRL</b>' });
  await next(3);
  assert.ok((await page.$eval('#summary', (el) => el.innerText)).includes('A & B <Design>'));
  assert.equal(await page.locator('#summary design, #summary b').count(), 0);
  await page.click('.btn-generate');
  const text = await page.$eval('#contract-doc', (el) => el.innerText);
  assert.ok(text.includes('A & B <Design>') && text.includes('"Firma" <b>SRL</b>'), text.slice(0, 600));
  assert.equal(await page.locator('#contract-doc design, #contract-doc b').count(), 0);
});

test('datele apar într-un singur format: zz.ll.aaaa în română, zz/ll/aaaa în engleză', async () => {
  await page.fill('#f-nume', 'Ana Popescu');
  await page.fill('#c-nume', 'Firma SRL');
  await next(1);
  await page.fill('#p-titlu', 'Site web');
  await page.fill('#p-start', '2026-12-25');
  await page.fill('#p-end', '2027-01-15');
  await next(2);
  await page.fill('#pl-valoare', '2500');
  await next(3);
  assert.ok((await page.$eval('#summary', (el) => el.innerText)).includes('25.12.2026 → 15.01.2027'));
  await page.click('.btn-generate');
  const text = await page.$eval('#contract-doc', (el) => el.innerText);
  const [ro, en] = text.split('SERVICE AGREEMENT');
  assert.ok(ro.includes('25.12.2026') && ro.includes('15.01.2027'));
  assert.ok(en.includes('25/12/2026') && en.includes('15/01/2027'));
  assert.doesNotMatch(text, /\d{4}-\d{2}-\d{2}/);
});

test('pagina nu are casetă de reclamă', async () => {
  assert.equal(await page.locator('.ad-slot').count(), 0);
  assert.doesNotMatch(await page.content(), /AdSense/i);
});
