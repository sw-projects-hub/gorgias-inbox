import type { NoticeKind } from "@/db/schema";
import type { FormLang } from "@/lib/returns/i18n";

/**
 * The delivery notices in each store language. Placeholders: {name} {order} {store} {window}
 * {courier} {link} {days}; {cod} is replaced by the cash-on-delivery line (or nothing).
 */
type Texts = Record<NoticeKind, { subject: string; body: string }> & { cod: string; sign: string };

export const NOTICE_TEXTS: Record<FormLang, Texts> = {
  bg: {
    arriving: {
      subject: "Пратката ви {order} пристига скоро",
      body: "Здравейте, {name}!\n\nПратката с поръчка {order} вече е при куриера {courier} и най-вероятно ще пристигне {window}.{cod}\nМоля, дръжте телефона си включен, за да може куриерът да се свърже с вас.\n\nМожете да я проследите тук: {link}",
    },
    at_pickup: {
      subject: "Пратката ви {order} ви чака",
      body: "Здравейте, {name}!\n\nПратката с поръчка {order} ви очаква за получаване: куриерът {courier} я е оставил в офис или автомат.{cod}\nМоля, вземете я в следващите дни: ако не бъде получена навреме, тя ще се върне при нас.\n\nКъде е и как да я вземете: {link}",
    },
    pickup_reminder: {
      subject: "⏰ Последен шанс: вземете пратката си {order}, преди да се върне!",
      body: "Здравейте, {name}!\n\nНапомняме ви, че пратката с поръчка {order} ви чака от {days} дни в офис или автомат на {courier}.{cod}\nСкоро срокът за получаване изтича и тя ще бъде върната. Ако имате нужда от помощ, просто отговорете на този имейл.\n\nКъде е: {link}",
    },
    cod: "\nСума за плащане при получаване: {amount}.",
    sign: "\n\nПоздрави,\nЕкипът на {store}",
  },
  en: {
    arriving: {
      subject: "Your parcel {order} is arriving soon",
      body: "Hello {name},\n\nYour order {order} is with the courier {courier} and will most likely arrive {window}.{cod}\nPlease keep your phone on so the courier can reach you.\n\nTrack it here: {link}",
    },
    at_pickup: {
      subject: "Your parcel {order} is waiting for you",
      body: "Hello {name},\n\nYour order {order} is ready for collection: the courier {courier} has left it at a pickup point or parcel locker.{cod}\nPlease collect it in the next few days; if it isn't collected in time, it will be returned to us.\n\nWhere it is and how to collect it: {link}",
    },
    pickup_reminder: {
      subject: "⏰ Last chance: pick up your parcel {order} before it's sent back!",
      body: "Hello {name},\n\nJust a reminder that your order {order} has been waiting for {days} days at a {courier} pickup point or locker.{cod}\nThe collection period ends soon and the parcel will then be returned. If you need help, just reply to this email.\n\nWhere it is: {link}",
    },
    cod: "\nAmount to pay on delivery: {amount}.",
    sign: "\n\nKind regards,\nThe {store} team",
  },
  sk: {
    arriving: {
      subject: "Vaša zásielka {order} čoskoro dorazí",
      body: "Dobrý deň, {name},\n\nzásielka s objednávkou {order} je už u kuriéra {courier} a s najväčšou pravdepodobnosťou dorazí {window}.{cod}\nProsím, majte zapnutý telefón, aby vás kuriér mohol kontaktovať.\n\nZásielku môžete sledovať tu: {link}",
    },
    at_pickup: {
      subject: "Vaša zásielka {order} na vás čaká",
      body: "Dobrý deň, {name},\n\nzásielka s objednávkou {order} je pripravená na vyzdvihnutie: kuriér {courier} ju uložil na výdajnom mieste alebo v boxe.{cod}\nProsím, vyzdvihnite si ju v najbližších dňoch, inak sa vráti späť k nám.\n\nKde je a ako ju vyzdvihnúť: {link}",
    },
    pickup_reminder: {
      subject: "⏰ Posledná šanca: vyzdvihnite si zásielku {order}, kým sa nevráti!",
      body: "Dobrý deň, {name},\n\npripomíname, že zásielka s objednávkou {order} na vás čaká už {days} dní na výdajnom mieste alebo v boxe {courier}.{cod}\nČoskoro uplynie lehota na vyzdvihnutie a zásielka sa vráti. Ak potrebujete pomoc, stačí odpovedať na tento e-mail.\n\nKde je: {link}",
    },
    cod: "\nSuma na úhradu pri prevzatí: {amount}.",
    sign: "\n\nS pozdravom,\ntím {store}",
  },
  cs: {
    arriving: {
      subject: "Vaše zásilka {order} brzy dorazí",
      body: "Dobrý den, {name},\n\nzásilka s objednávkou {order} je už u kurýra {courier} a nejspíš dorazí {window}.{cod}\nMějte prosím zapnutý telefon, aby vás kurýr mohl kontaktovat.\n\nZásilku můžete sledovat zde: {link}",
    },
    at_pickup: {
      subject: "Vaše zásilka {order} na vás čeká",
      body: "Dobrý den, {name},\n\nzásilka s objednávkou {order} je připravena k vyzvednutí: kurýr {courier} ji uložil na výdejním místě nebo v boxu.{cod}\nVyzvedněte si ji prosím v nejbližších dnech, jinak se vrátí zpět k nám.\n\nKde je a jak ji vyzvednout: {link}",
    },
    pickup_reminder: {
      subject: "⏰ Poslední šance: vyzvedněte si zásilku {order}, než se vrátí!",
      body: "Dobrý den, {name},\n\npřipomínáme, že zásilka s objednávkou {order} na vás čeká už {days} dní na výdejním místě nebo v boxu {courier}.{cod}\nBrzy vyprší lhůta k vyzvednutí a zásilka se vrátí. Pokud potřebujete pomoc, stačí odpovědět na tento e-mail.\n\nKde je: {link}",
    },
    cod: "\nČástka k úhradě při převzetí: {amount}.",
    sign: "\n\nS pozdravem,\ntým {store}",
  },
  pl: {
    arriving: {
      subject: "Twoja przesyłka {order} wkrótce dotrze",
      body: "Dzień dobry, {name},\n\nprzesyłka z zamówieniem {order} jest już u kuriera {courier} i najprawdopodobniej dotrze {window}.{cod}\nProsimy mieć włączony telefon, aby kurier mógł się z Tobą skontaktować.\n\nŚledź przesyłkę tutaj: {link}",
    },
    at_pickup: {
      subject: "Twoja przesyłka {order} czeka na odbiór",
      body: "Dzień dobry, {name},\n\nprzesyłka z zamówieniem {order} czeka na odbiór: kurier {courier} zostawił ją w punkcie odbioru lub paczkomacie.{cod}\nProsimy odebrać ją w najbliższych dniach, w przeciwnym razie wróci do nas.\n\nGdzie jest i jak ją odebrać: {link}",
    },
    pickup_reminder: {
      subject: "⏰ Ostatnia szansa: odbierz przesyłkę {order}, zanim wróci do nadawcy!",
      body: "Dzień dobry, {name},\n\nprzypominamy, że przesyłka z zamówieniem {order} czeka na Ciebie od {days} dni w punkcie odbioru lub paczkomacie {courier}.{cod}\nWkrótce minie termin odbioru i paczka zostanie zwrócona. Jeśli potrzebujesz pomocy, po prostu odpowiedz na tego e-maila.\n\nGdzie jest: {link}",
    },
    cod: "\nKwota do zapłaty przy odbiorze: {amount}.",
    sign: "\n\nPozdrawiamy,\nzespół {store}",
  },
  hu: {
    arriving: {
      subject: "{order} csomagja hamarosan megérkezik",
      body: "Kedves {name}!\n\nA(z) {order} rendelés csomagja már a(z) {courier} futárszolgálatnál van, és várhatóan {window} érkezik.{cod}\nKérjük, tartsa bekapcsolva a telefonját, hogy a futár elérhesse.\n\nItt követheti: {link}",
    },
    at_pickup: {
      subject: "{order} csomagja átvételre vár",
      body: "Kedves {name}!\n\nA(z) {order} rendelés csomagja átvételre vár: a(z) {courier} futár egy átvevőponton vagy csomagautomatában hagyta.{cod}\nKérjük, vegye át a következő napokban, különben visszaküldik hozzánk.\n\nHol van és hogyan veheti át: {link}",
    },
    pickup_reminder: {
      subject: "⏰ Utolsó esély: vegye át a(z) {order} csomagját, mielőtt visszaküldik!",
      body: "Kedves {name}!\n\nEmlékeztetjük, hogy a(z) {order} rendelés csomagja már {days} napja várja Önt a(z) {courier} átvevőpontján vagy automatájában.{cod}\nHamarosan lejár az átvételi határidő, és a csomag visszakerül hozzánk. Ha segítségre van szüksége, csak válaszoljon erre az e-mailre.\n\nHol van: {link}",
    },
    cod: "\nÁtvételkor fizetendő összeg: {amount}.",
    sign: "\n\nÜdvözlettel,\na(z) {store} csapata",
  },
  hr: {
    arriving: {
      subject: "Vaša pošiljka {order} uskoro stiže",
      body: "Poštovani/a {name},\n\npošiljka s narudžbom {order} već je kod dostavne službe {courier} i najvjerojatnije stiže {window}.{cod}\nMolimo držite mobitel uključenim kako bi vas dostavljač mogao kontaktirati.\n\nPošiljku možete pratiti ovdje: {link}",
    },
    at_pickup: {
      subject: "Vaša pošiljka {order} čeka vas",
      body: "Poštovani/a {name},\n\npošiljka s narudžbom {order} spremna je za preuzimanje: {courier} ju je ostavio u paketomatu ili na mjestu preuzimanja.{cod}\nMolimo preuzmite je u sljedećih nekoliko dana, inače će se vratiti nama.\n\nGdje je i kako je preuzeti: {link}",
    },
    pickup_reminder: {
      subject: "⏰ Zadnja prilika: preuzmite pošiljku {order} prije nego što se vrati!",
      body: "Poštovani/a {name},\n\npodsjećamo vas da pošiljka s narudžbom {order} čeka već {days} dana u paketomatu ili na mjestu preuzimanja ({courier}).{cod}\nUskoro istječe rok za preuzimanje i pošiljka će biti vraćena. Ako trebate pomoć, samo odgovorite na ovaj e-mail.\n\nGdje je: {link}",
    },
    cod: "\nIznos za plaćanje pri preuzimanju: {amount}.",
    sign: "\n\nLijep pozdrav,\ntim {store}",
  },
  lt: {
    arriving: {
      subject: "Jūsų siunta {order} netrukus atvyks",
      body: "Sveiki, {name},\n\nsiunta su užsakymu {order} jau yra pas kurjerį {courier} ir greičiausiai atvyks {window}.{cod}\nPrašome laikyti įjungtą telefoną, kad kurjeris galėtų su jumis susisiekti.\n\nSiuntą galite sekti čia: {link}",
    },
    at_pickup: {
      subject: "Jūsų siunta {order} laukia jūsų",
      body: "Sveiki, {name},\n\nsiunta su užsakymu {order} paruošta atsiimti: {courier} paliko ją atsiėmimo punkte arba paštomate.{cod}\nPrašome atsiimti ją per artimiausias dienas, kitaip ji bus grąžinta mums.\n\nKur ji yra ir kaip atsiimti: {link}",
    },
    pickup_reminder: {
      subject: "⏰ Paskutinė galimybė: atsiimkite siuntą {order}, kol jos negrąžino!",
      body: "Sveiki, {name},\n\nprimename, kad siunta su užsakymu {order} jūsų laukia jau {days} d. {courier} atsiėmimo punkte arba paštomate.{cod}\nNetrukus baigsis atsiėmimo terminas ir siunta bus grąžinta. Jei reikia pagalbos, tiesiog atsakykite į šį laišką.\n\nKur ji yra: {link}",
    },
    cod: "\nSuma, kurią reikės sumokėti atsiimant: {amount}.",
    sign: "\n\nPagarbiai,\n{store} komanda",
  },
  el: {
    arriving: {
      subject: "Το δέμα σας {order} φτάνει σύντομα",
      body: "Γεια σας {name},\n\nτο δέμα της παραγγελίας {order} βρίσκεται ήδη στην {courier} και πιθανότατα θα φτάσει {window}.{cod}\nΠαρακαλούμε κρατήστε το τηλέφωνό σας ανοιχτό, ώστε ο courier να μπορεί να επικοινωνήσει μαζί σας.\n\nΠαρακολουθήστε το εδώ: {link}",
    },
    at_pickup: {
      subject: "Το δέμα σας {order} σας περιμένει",
      body: "Γεια σας {name},\n\nτο δέμα της παραγγελίας {order} είναι έτοιμο για παραλαβή: η {courier} το άφησε σε κατάστημα ή θυρίδα παραλαβής.{cod}\nΠαρακαλούμε παραλάβετέ το τις επόμενες ημέρες, αλλιώς θα επιστραφεί σε εμάς.\n\nΠού βρίσκεται και πώς να το παραλάβετε: {link}",
    },
    pickup_reminder: {
      subject: "⏰ Τελευταία ευκαιρία: παραλάβετε το δέμα σας {order} πριν επιστραφεί!",
      body: "Γεια σας {name},\n\nσας υπενθυμίζουμε ότι το δέμα της παραγγελίας {order} σας περιμένει εδώ και {days} ημέρες σε σημείο ή θυρίδα παραλαβής της {courier}.{cod}\nΗ προθεσμία παραλαβής λήγει σύντομα και το δέμα θα επιστραφεί. Αν χρειάζεστε βοήθεια, απλώς απαντήστε σε αυτό το email.\n\nΠού βρίσκεται: {link}",
    },
    cod: "\nΠοσό πληρωμής κατά την παραλαβή: {amount}.",
    sign: "\n\nΜε εκτίμηση,\nΗ ομάδα του {store}",
  },
  it: {
    arriving: {
      subject: "Il tuo pacco {order} arriva presto",
      body: "Ciao {name},\n\nil pacco dell'ordine {order} è già al corriere {courier} e molto probabilmente arriverà {window}.{cod}\nTieni il telefono acceso, così il corriere potrà contattarti.\n\nPuoi seguirlo qui: {link}",
    },
    at_pickup: {
      subject: "Il tuo pacco {order} ti aspetta",
      body: "Ciao {name},\n\nil pacco dell'ordine {order} è pronto per il ritiro: il corriere {courier} l'ha lasciato in un punto di ritiro o locker.{cod}\nRitiralo nei prossimi giorni, altrimenti tornerà da noi.\n\nDove si trova e come ritirarlo: {link}",
    },
    pickup_reminder: {
      subject: "⏰ Ultima occasione: ritira il tuo pacco {order} prima che torni indietro!",
      body: "Ciao {name},\n\nti ricordiamo che il pacco dell'ordine {order} ti aspetta da {days} giorni in un punto di ritiro o locker {courier}.{cod}\nIl periodo di ritiro sta per scadere e il pacco verrà restituito. Se hai bisogno di aiuto, rispondi pure a questa email.\n\nDove si trova: {link}",
    },
    cod: "\nImporto da pagare alla consegna: {amount}.",
    sign: "\n\nCordiali saluti,\nIl team di {store}",
  },
};

const LOCALE: Record<FormLang, string> = { bg: "bg-BG", en: "en-GB", sk: "sk-SK", cs: "cs-CZ", pl: "pl-PL", hu: "hu-HU", hr: "hr-HR", lt: "lt-LT", el: "el-GR", it: "it-IT" };

/**
 * "around 21 December" / "between 20 December and 21 December", in the customer's language. Dates
 * only (no weekdays), so the phrase reads right after "will arrive" in every language's grammar.
 */
export function windowText(lang: FormLang, lo: number, hi: number) {
  const day = (t: number) => new Intl.DateTimeFormat(LOCALE[lang], { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(t));
  const one: Record<FormLang, string> = { bg: "около {a}", en: "around {a}", sk: "okolo {a}", cs: "kolem {a}", pl: "około {a}", hu: "{a} körül", hr: "oko {a}", lt: "apie {a}", el: "γύρω στις {a}", it: "intorno al {a}" };
  const two: Record<FormLang, string> = { bg: "между {a} и {b}", en: "between {a} and {b}", sk: "od {a} do {b}", cs: "od {a} do {b}", pl: "od {a} do {b}", hu: "{a} és {b} között", hr: "od {a} do {b}", lt: "nuo {a} iki {b}", el: "από {a} έως {b}", it: "tra il {a} e il {b}" };
  const same = new Date(lo).toISOString().slice(0, 10) === new Date(hi).toISOString().slice(0, 10);
  return (same ? one[lang] : two[lang]).replace("{a}", day(lo)).replace("{b}", day(hi));
}

export const moneyText = (lang: FormLang, amount: string, currency: string) =>
  new Intl.NumberFormat(LOCALE[lang], { style: "currency", currency }).format(Number(amount));

/** The finished subject and body for one notice. */
export function noticeText(lang: FormLang, kind: NoticeKind, v: { name: string; order: string; store: string; window?: string; courier: string; link: string; days?: number; cod?: string | null }) {
  const t = NOTICE_TEXTS[lang];
  const fill = (s: string) =>
    s
      .replaceAll("{name}", v.name)
      .replaceAll("{order}", v.order)
      .replaceAll("{store}", v.store)
      .replaceAll("{window}", v.window ?? "")
      .replaceAll("{courier}", v.courier)
      .replaceAll("{link}", v.link)
      .replaceAll("{days}", String(v.days ?? ""))
      .replaceAll("{cod}", v.cod ? t.cod.replace("{amount}", v.cod) : "");
  return { subject: fill(t[kind].subject), body: fill(t[kind].body) + fill(t.sign) };
}
