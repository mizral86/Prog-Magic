// Gioca > Impara > Storia: la lore del Multiverso di Magic in breve.
//
// I testi sono riassunti scritti per l'app (italiano e inglese), non copiati
// dalla storia ufficiale di Wizards né dalle wiki: per il racconto completo c'è
// il link alla pagina ufficiale. Le illustrazioni sono quelle delle carte,
// scaricate da Scryfall (set + numero) e mostrate con il nome dell'artista.
//
// Per aggiungere un piano, un personaggio o una saga basta aggiungere una voce
// qui sotto: le pagine e i collegamenti dalla scheda carta si creano da soli.

/** Testo in italiano e inglese. */
export type T = [string, string];

/** Carta da cui prendere l'illustrazione (codice set + numero da collezione). */
export interface ArtRef {
  set: string;
  num: string;
}

export interface Faction {
  name: T;
  colors: string; // "WU", "BRG"…
  sub: T;
}

export interface Plane {
  id: string;
  name: T;
  sub: T;
  art: ArtRef;
  /** Paragrafi; **grassetto** ammesso. */
  text: T[];
  factionsTitle?: T;
  factions?: Faction[];
  /** Edizioni ambientate qui (codici Scryfall, in ordine di uscita). */
  sets: string[];
  /** Planeswalker che si incontrano qui (id di WALKERS). */
  people: string[];
}

export interface Moment {
  year: string;
  where: T;
  what: T;
}

export interface Walker {
  id: string;
  name: string;
  full: string;
  /** Sottotipo sulle carte ("Planeswalker — Chandra"). */
  subtype: string;
  colors: string; // "" = incolore
  title: T;
  home: string; // id di PLANES, o "" se fuori elenco
  homeName: T;
  group?: T;
  art: ArtRef;
  text: T[];
  moments: Moment[];
}

export interface Chapter {
  id: string;
  title: T;
  text: T[];
  /** Edizioni che raccontano questo capitolo. */
  sets: string[];
}

export interface Saga {
  id: string;
  title: T;
  sub: T;
  years: T;
  art: ArtRef;
  planes: string[];
  walkers: string[];
  chapters: Chapter[];
}

export const STORY_URL = "https://magic.wizards.com/en/story";

/** Edizioni citate: nome (come su Scryfall) e anno. */
export const SETS: Record<string, [string, number]> = {
  leg: ["Legends", 1994],
  atq: ["Antiquities", 1994],
  mir: ["Mirage", 1996],
  wth: ["Weatherlight", 1997],
  tmp: ["Tempest", 1997],
  usg: ["Urza's Saga", 1998],
  ulg: ["Urza's Legacy", 1999],
  uds: ["Urza's Destiny", 1999],
  inv: ["Invasion", 2000],
  pls: ["Planeshift", 2001],
  apc: ["Apocalypse", 2001],
  mrd: ["Mirrodin", 2003],
  chk: ["Champions of Kamigawa", 2004],
  bok: ["Betrayers of Kamigawa", 2005],
  sok: ["Saviors of Kamigawa", 2005],
  rav: ["Ravnica: City of Guilds", 2005],
  gpt: ["Guildpact", 2006],
  dis: ["Dissension", 2006],
  tsp: ["Time Spiral", 2006],
  plc: ["Planar Chaos", 2007],
  fut: ["Future Sight", 2007],
  lrw: ["Lorwyn", 2007],
  ala: ["Shards of Alara", 2008],
  zen: ["Zendikar", 2009],
  wwk: ["Worldwake", 2010],
  roe: ["Rise of the Eldrazi", 2010],
  som: ["Scars of Mirrodin", 2010],
  mbs: ["Mirrodin Besieged", 2011],
  nph: ["New Phyrexia", 2011],
  isd: ["Innistrad", 2011],
  dka: ["Dark Ascension", 2012],
  avr: ["Avacyn Restored", 2012],
  rtr: ["Return to Ravnica", 2012],
  gtc: ["Gatecrash", 2013],
  dgm: ["Dragon's Maze", 2013],
  ths: ["Theros", 2013],
  bng: ["Born of the Gods", 2014],
  jou: ["Journey into Nyx", 2014],
  ktk: ["Khans of Tarkir", 2014],
  frf: ["Fate Reforged", 2015],
  dtk: ["Dragons of Tarkir", 2015],
  ori: ["Magic Origins", 2015],
  bfz: ["Battle for Zendikar", 2015],
  ogw: ["Oath of the Gatewatch", 2016],
  soi: ["Shadows over Innistrad", 2016],
  emn: ["Eldritch Moon", 2016],
  cn2: ["Conspiracy: Take the Crown", 2016],
  kld: ["Kaladesh", 2016],
  aer: ["Aether Revolt", 2017],
  akh: ["Amonkhet", 2017],
  hou: ["Hour of Devastation", 2017],
  xln: ["Ixalan", 2017],
  rix: ["Rivals of Ixalan", 2018],
  dom: ["Dominaria", 2018],
  grn: ["Guilds of Ravnica", 2018],
  rna: ["Ravnica Allegiance", 2019],
  war: ["War of the Spark", 2019],
  eld: ["Throne of Eldraine", 2019],
  thb: ["Theros Beyond Death", 2020],
  znr: ["Zendikar Rising", 2020],
  mid: ["Innistrad: Midnight Hunt", 2021],
  vow: ["Innistrad: Crimson Vow", 2021],
  neo: ["Kamigawa: Neon Dynasty", 2022],
  dmu: ["Dominaria United", 2022],
  bro: ["The Brothers' War", 2022],
  one: ["Phyrexia: All Will Be One", 2023],
  mom: ["March of the Machine", 2023],
  mat: ["March of the Machine: The Aftermath", 2023],
  woe: ["Wilds of Eldraine", 2023],
  lci: ["The Lost Caverns of Ixalan", 2023],
  mkm: ["Murders at Karlov Manor", 2024],
  tdm: ["Tarkir: Dragonstorm", 2025],
};

export const PLANES: Plane[] = [
  {
    id: "dominaria",
    name: ["Dominaria", "Dominaria"],
    sub: ["Dove tutto è cominciato", "Where it all began"],
    art: { set: "dmu", num: "265" },
    text: [
      [
        "Dominaria è il piano più antico della storia di Magic: le prime edizioni erano ambientate qui. È un mondo di continenti, imperi e accademie di magia, segnato da migliaia di anni di guerre e catastrofi.",
        "Dominaria is the oldest plane in Magic's story: the first sets took place here. It is a world of continents, empires and schools of magic, scarred by thousands of years of wars and disasters.",
      ],
      [
        "Qui due fratelli, **Urza e Mishra**, hanno distrutto un continente; qui **Phyrexia** ha lanciato la sua prima invasione; e qui il tempo stesso si è spezzato, cambiando per sempre i planeswalker di tutto il Multiverso.",
        "Here two brothers, **Urza and Mishra**, destroyed a continent; here **Phyrexia** launched its first invasion; and here time itself broke apart, changing planeswalkers across the Multiverse forever.",
      ],
    ],
    sets: ["atq", "mir", "wth", "usg", "ulg", "uds", "inv", "pls", "apc", "tsp", "plc", "fut", "dom", "dmu", "bro"],
    people: ["teferi", "karn", "liliana"],
  },
  {
    id: "ravnica",
    name: ["Ravnica", "Ravnica"],
    sub: ["La città-mondo delle dieci gilde", "The city-world of ten guilds"],
    art: { set: "grn", num: "260" },
    text: [
      [
        "Ravnica è un piano coperto quasi tutto da una sola città. Non c'è un re: il potere è diviso tra **dieci gilde**, ognuna legata a due colori di mana e a un compito, dalla legge al commercio, dalla guerra alla ricerca.",
        "Ravnica is a plane covered almost entirely by a single city. There is no king: power is split among **ten guilds**, each tied to two colors of mana and to a duty, from law to trade, from war to research.",
      ],
      [
        "Un antico patto magico, il **Patto delle Gilde**, le teneva in equilibrio. Quando si è rotto sono cominciati secoli di intrighi, fino alla **Guerra della Scintilla**, quando il drago Nicol Bolas ha usato la città come trappola per i planeswalker.",
        "An ancient magical pact, the **Guildpact**, kept them in balance. When it broke, centuries of intrigue followed, up to the **War of the Spark**, when the dragon Nicol Bolas used the city as a trap for planeswalkers.",
      ],
    ],
    factionsTitle: ["Le dieci gilde", "The ten guilds"],
    factions: [
      { name: ["Azorius", "Azorius"], colors: "WU", sub: ["legge e ordine", "law and order"] },
      { name: ["Dimir", "Dimir"], colors: "UB", sub: ["spie e segreti", "spies and secrets"] },
      { name: ["Rakdos", "Rakdos"], colors: "BR", sub: ["circo e caos", "carnival and chaos"] },
      { name: ["Gruul", "Gruul"], colors: "RG", sub: ["clan selvaggi", "wild clans"] },
      { name: ["Selesnya", "Selesnya"], colors: "GW", sub: ["armonia del gruppo", "harmony of the many"] },
      { name: ["Orzhov", "Orzhov"], colors: "WB", sub: ["chiesa e debiti", "church and debt"] },
      { name: ["Izzet", "Izzet"], colors: "UR", sub: ["inventori folli", "mad inventors"] },
      { name: ["Golgari", "Golgari"], colors: "BG", sub: ["vita dalla morte", "life from death"] },
      { name: ["Boros", "Boros"], colors: "RW", sub: ["esercito della giustizia", "army of justice"] },
      { name: ["Simic", "Simic"], colors: "GU", sub: ["biologi mutanti", "mutant biologists"] },
    ],
    sets: ["rav", "gpt", "dis", "rtr", "gtc", "dgm", "grn", "rna", "war", "mkm"],
    people: ["jace", "vraska", "kaya", "bolas"],
  },
  {
    id: "innistrad",
    name: ["Innistrad", "Innistrad"],
    sub: ["Vampiri, lupi mannari e chiese assediate", "Vampires, werewolves and besieged churches"],
    art: { set: "mid", num: "382" },
    text: [
      [
        "Innistrad è un piano gotico dove gli umani vivono assediati: di notte escono **vampiri, lupi mannari, zombi e spiriti**. Per secoli li ha protetti l'angelo **Avacyn**, creata dal vampiro Sorin Markov per evitare che la sua stessa specie restasse senza prede.",
        "Innistrad is a gothic plane where humans live under siege: at night come **vampires, werewolves, zombies and spirits**. For centuries they were protected by the angel **Avacyn**, created by the vampire Sorin Markov so his own kind would not run out of prey.",
      ],
      [
        "Quando Avacyn sparisce e poi impazzisce, gli umani restano soli. Più tardi il ciclo di giorno e notte si rompe e le notti diventano sempre più lunghe.",
        "When Avacyn disappears and later goes mad, humanity is left alone. Later still, the cycle of day and night breaks and the nights grow longer and longer.",
      ],
    ],
    factionsTitle: ["Chi abita la notte", "Who rules the night"],
    factions: [
      { name: ["Umani", "Humans"], colors: "W", sub: ["chiesa e cacciatori", "church and hunters"] },
      { name: ["Spiriti", "Spirits"], colors: "WU", sub: ["anime inquiete", "restless souls"] },
      { name: ["Zombi e skaab", "Zombies & skaabs"], colors: "UB", sub: ["morti ricuciti", "stitched dead"] },
      { name: ["Vampiri", "Vampires"], colors: "BR", sub: ["antiche casate", "ancient bloodlines"] },
      { name: ["Lupi mannari", "Werewolves"], colors: "RG", sub: ["la bestia sotto la luna", "the beast under the moon"] },
    ],
    sets: ["isd", "dka", "avr", "soi", "emn", "mid", "vow"],
    people: ["sorin", "liliana"],
  },
  {
    id: "zendikar",
    name: ["Zendikar", "Zendikar"],
    sub: ["Terra selvaggia che si ribella", "A wild land that fights back"],
    art: { set: "znr", num: "383" },
    text: [
      [
        "Zendikar è un mondo di avventura: rovine antiche, montagne sospese nel vuoto e una natura violenta chiamata **il Tumulto**, che cambia il paesaggio da un giorno all'altro. Esploratori e cercatori di tesori ci rischiano la vita ogni giorno.",
        "Zendikar is a world of adventure: ancient ruins, mountains floating in the air and a violent nature called **the Roil**, which reshapes the land overnight. Explorers and treasure hunters risk their lives every day.",
      ],
      [
        "Le strane pietre chiamate **edri** erano in realtà una prigione: tenevano chiusi gli **Eldrazi**, creature colossali venute da fuori dal Multiverso che divorano interi mondi.",
        "The strange stones called **hedrons** were actually a prison: they held the **Eldrazi**, colossal beings from outside the Multiverse that devour whole worlds.",
      ],
    ],
    sets: ["zen", "wwk", "roe", "bfz", "ogw", "znr"],
    people: ["nissa", "gideon", "ugin", "sorin"],
  },
  {
    id: "kaladesh",
    name: ["Kaladesh", "Kaladesh"],
    sub: ["Inventori, etere e grandi fiere", "Inventors, aether and grand fairs"],
    art: { set: "kld", num: "253" },
    text: [
      [
        "Kaladesh è un piano pieno di inventori: l'**etere**, un'energia che scorre nell'aria, alimenta automi, veicoli e macchine meravigliose. La sua capitale, Ghirapur, ospita la grande **Fiera degli Inventori**.",
        "Kaladesh is a plane full of inventors: **aether**, an energy flowing through the air, powers automatons, vehicles and wondrous machines. Its capital, Ghirapur, hosts the great **Inventors' Fair**.",
      ],
      [
        "Dietro la bellezza c'è il **Consolato**, che controlla l'etere e perseguita chi inventa senza permesso. È il piano d'origine di Chandra, che ci torna da adulta per aiutare la rivolta.",
        "Behind the beauty stands the **Consulate**, which controls the aether and hunts down unlicensed inventors. It is Chandra's home plane, and she returns as an adult to help the revolt.",
      ],
    ],
    sets: ["kld", "aer"],
    people: ["chandra"],
  },
  {
    id: "theros",
    name: ["Theros", "Theros"],
    sub: ["Dèi, eroi e mostri", "Gods, heroes and monsters"],
    art: { set: "thb", num: "278" },
    text: [
      [
        "Theros è un piano ispirato ai miti dell'antica Grecia. Gli **dèi** esistono davvero e diventano forti quanto più i mortali credono in loro; eroi e mostri si sfidano sotto gli occhi del cielo stellato di **Nyx**.",
        "Theros is a plane inspired by ancient Greek myths. The **gods** are real and grow stronger the more mortals believe in them; heroes and monsters clash under the starry sky of **Nyx**.",
      ],
      [
        "Qui è nato Gideon, e qui Elspeth trova e perde la pace. Chi muore finisce negli **Inferi**, e uscirne è quasi impossibile.",
        "Gideon was born here, and here Elspeth finds and loses peace. Those who die go to the **Underworld**, and leaving it is almost impossible.",
      ],
    ],
    factionsTitle: ["Alcuni dèi", "Some of the gods"],
    factions: [
      { name: ["Heliod", "Heliod"], colors: "W", sub: ["il sole", "the sun"] },
      { name: ["Thassa", "Thassa"], colors: "U", sub: ["il mare", "the sea"] },
      { name: ["Erebos", "Erebos"], colors: "B", sub: ["i morti", "the dead"] },
      { name: ["Purphoros", "Purphoros"], colors: "R", sub: ["la forgia", "the forge"] },
      { name: ["Nylea", "Nylea"], colors: "G", sub: ["la caccia", "the hunt"] },
    ],
    sets: ["ths", "bng", "jou", "thb"],
    people: ["elspeth", "gideon", "ajani"],
  },
  {
    id: "kamigawa",
    name: ["Kamigawa", "Kamigawa"],
    sub: ["Spiriti kami e città al neon", "Kami spirits and neon cities"],
    art: { set: "neo", num: "285" },
    text: [
      [
        "Kamigawa è un piano ispirato al Giappone, dove ogni cosa ha uno spirito, un **kami**. Nella sua prima storia gli spiriti dichiarano guerra ai mortali: la **Guerra dei Kami** nasce da un furto commesso dal daimyo Konda.",
        "Kamigawa is a plane inspired by Japan, where everything has a spirit, a **kami**. In its first story the spirits declare war on mortals: the **Kami War** begins with a theft by the daimyo Konda.",
      ],
      [
        "Secoli dopo Kamigawa è diventata un mondo di tecnologia e neon, con ninja, samurai e mech, dove le tradizioni convivono con le macchine e l'imperatrice scompare misteriosamente.",
        "Centuries later Kamigawa has become a world of technology and neon, with ninjas, samurai and mechs, where tradition lives alongside machines and the emperor mysteriously vanishes.",
      ],
    ],
    sets: ["chk", "bok", "sok", "neo"],
    people: [],
  },
  {
    id: "amonkhet",
    name: ["Amonkhet", "Amonkhet"],
    sub: ["Il deserto preparato da un drago", "A desert prepared by a dragon"],
    art: { set: "akh", num: "255" },
    text: [
      [
        "Amonkhet è un piano desertico ispirato all'antico Egitto. I giovani affrontano le **Prove** degli dèi per ottenere una morte gloriosa e aspettano il ritorno del **Dio-Faraone**.",
        "Amonkhet is a desert plane inspired by ancient Egypt. The young face the gods' **Trials** to earn a glorious death and await the return of the **God-Pharaoh**.",
      ],
      [
        "Il Dio-Faraone è in realtà **Nicol Bolas**: il piano intero è una trappola per creare un esercito di guerrieri non morti, gli **Eterni**, da usare nella sua guerra.",
        "The God-Pharaoh is really **Nicol Bolas**: the whole plane is a trap built to create an army of undead warriors, the **Eternals**, for use in his war.",
      ],
    ],
    sets: ["akh", "hou"],
    people: ["bolas", "liliana", "gideon"],
  },
  {
    id: "eldraine",
    name: ["Eldraine", "Eldraine"],
    sub: ["Fiabe, corti e boschi stregati", "Fairy tales, courts and enchanted woods"],
    art: { set: "woe", num: "275" },
    text: [
      [
        "Eldraine è il piano delle fiabe: cavalieri, streghe, castelli e incantesimi. Il **Regno** è diviso in cinque corti, mentre nei **Boschi Selvaggi** vivono fate e creature imprevedibili.",
        "Eldraine is the plane of fairy tales: knights, witches, castles and curses. The **Realm** is split into five courts, while the **Wilds** are home to faeries and unpredictable creatures.",
      ],
      [
        "Tra re scomparsi, maledizioni del sonno e baratti con le fate, ogni storia ha una morale, e non sempre è quella che ti aspetti.",
        "Between missing kings, sleeping curses and bargains with the fae, every story has a moral, and it is not always the one you expect.",
      ],
    ],
    factionsTitle: ["Le cinque corti", "The five courts"],
    factions: [
      { name: ["Ardenvale", "Ardenvale"], colors: "W", sub: ["virtù della lealtà", "loyalty"] },
      { name: ["Vantress", "Vantress"], colors: "U", sub: ["virtù della conoscenza", "knowledge"] },
      { name: ["Locthwain", "Locthwain"], colors: "B", sub: ["virtù della perseveranza", "persistence"] },
      { name: ["Embereth", "Embereth"], colors: "R", sub: ["virtù del coraggio", "courage"] },
      { name: ["Garenbrig", "Garenbrig"], colors: "G", sub: ["virtù della forza", "strength"] },
    ],
    sets: ["eld", "woe"],
    people: [],
  },
  {
    id: "phyrexia",
    name: ["Nuova Phyrexia", "New Phyrexia"],
    sub: ["Il piano che vuole completare tutti", "The plane that would complete everyone"],
    art: { set: "one", num: "274" },
    text: [
      [
        "Questo piano nasce come **Mirrodin**, un mondo di metallo creato dal golem Karn. Ma Karn porta con sé, senza saperlo, una goccia di **olio scintillante** phyrexiano, che col tempo infetta tutto.",
        "This plane began as **Mirrodin**, a world of metal created by the golem Karn. But Karn unknowingly carried a drop of Phyrexian **glistening oil**, which slowly infected everything.",
      ],
      [
        "Mirrodin diventa **Nuova Phyrexia**, governata da cinque **Pretori**. Il loro sogno è la «completezza»: fondere carne e metallo in tutti gli esseri del Multiverso.",
        "Mirrodin becomes **New Phyrexia**, ruled by five **Praetors**. Their dream is “compleation”: fusing flesh and metal in every being of the Multiverse.",
      ],
    ],
    factionsTitle: ["I cinque Pretori", "The five Praetors"],
    factions: [
      { name: ["Elesh Norn", "Elesh Norn"], colors: "W", sub: ["la Madre delle Macchine", "the Mother of Machines"] },
      { name: ["Jin-Gitaxias", "Jin-Gitaxias"], colors: "U", sub: ["il sapere", "knowledge"] },
      { name: ["Sheoldred", "Sheoldred"], colors: "B", sub: ["la paura", "fear"] },
      { name: ["Urabrask", "Urabrask"], colors: "R", sub: ["la passione", "passion"] },
      { name: ["Vorinclex", "Vorinclex"], colors: "G", sub: ["la crescita", "growth"] },
    ],
    sets: ["mrd", "som", "mbs", "nph", "one"],
    people: ["karn", "elspeth", "ajani", "vraska", "jace", "nissa"],
  },
  {
    id: "ixalan",
    name: ["Ixalan", "Ixalan"],
    sub: ["Dinosauri, pirati e una città d'oro", "Dinosaurs, pirates and a golden city"],
    art: { set: "lci", num: "401" },
    text: [
      [
        "Ixalan è un piano di giungle e mari tropicali dove quattro popoli cercano la leggendaria città d'oro di **Orazca** e il suo tesoro, il **Sole Immortale**.",
        "Ixalan is a plane of jungles and tropical seas where four peoples hunt for the legendary golden city of **Orazca** and its treasure, the **Immortal Sun**.",
      ],
      [
        "Sotto la superficie si nasconde un mondo intero di caverne, il **nucleo** del piano, con antiche civiltà e segreti ancora più grandi.",
        "Beneath the surface lies a whole world of caverns, the plane's **core**, holding ancient civilizations and even bigger secrets.",
      ],
    ],
    factionsTitle: ["I quattro popoli", "The four peoples"],
    factions: [
      { name: ["Legione del Tramonto", "Legion of Dusk"], colors: "WB", sub: ["vampiri conquistadores", "vampire conquistadors"] },
      { name: ["Coalizione degli Sfrontati", "Brazen Coalition"], colors: "UR", sub: ["pirati", "pirates"] },
      { name: ["Impero del Sole", "Sun Empire"], colors: "RW", sub: ["guerrieri e dinosauri", "warriors and dinosaurs"] },
      { name: ["Araldi del Fiume", "River Heralds"], colors: "GU", sub: ["tritoni della giungla", "jungle merfolk"] },
    ],
    sets: ["xln", "rix", "lci"],
    people: ["vraska", "jace"],
  },
  {
    id: "tarkir",
    name: ["Tarkir", "Tarkir"],
    sub: ["Clan guerrieri e tempeste di draghi", "Warrior clans and dragonstorms"],
    art: { set: "tdm", num: "283" },
    text: [
      [
        "Tarkir è un piano di steppe e montagne diviso in **cinque clan**. Un tempo le tempeste generavano draghi senza sosta, ma quando lo spirito-drago **Ugin** muore, i draghi si estinguono e i clan dominano.",
        "Tarkir is a plane of steppes and mountains split into **five clans**. Once storms spawned dragons endlessly, but when the spirit dragon **Ugin** dies, the dragons die out and the clans rule.",
      ],
      [
        "Il planeswalker **Sarkhan Vol** torna indietro nel tempo e salva Ugin: la storia cambia e nasce un Tarkir governato dai **draghi**. Oggi draghi e clan convivono di nuovo.",
        "The planeswalker **Sarkhan Vol** travels back in time and saves Ugin: history changes and a Tarkir ruled by **dragons** is born. Today dragons and clans share the plane again.",
      ],
    ],
    factionsTitle: ["I cinque clan", "The five clans"],
    factions: [
      { name: ["Abzan", "Abzan"], colors: "WBG", sub: ["resistenza", "endurance"] },
      { name: ["Jeskai", "Jeskai"], colors: "URW", sub: ["astuzia", "cunning"] },
      { name: ["Sultai", "Sultai"], colors: "BGU", sub: ["spietatezza", "ruthlessness"] },
      { name: ["Mardu", "Mardu"], colors: "RWB", sub: ["velocità", "speed"] },
      { name: ["Temur", "Temur"], colors: "GUR", sub: ["ferocia", "savagery"] },
    ],
    sets: ["ktk", "frf", "dtk", "tdm"],
    people: ["sarkhan", "ugin"],
  },
];

export const WALKERS: Walker[] = [
  {
    id: "chandra",
    name: "Chandra",
    full: "Chandra Nalaar",
    subtype: "Chandra",
    colors: "R",
    title: ["Piromante", "Pyromancer"],
    home: "kaladesh",
    homeName: ["Kaladesh", "Kaladesh"],
    group: ["Sentinelle", "Gatewatch"],
    art: { set: "kld", num: "110" },
    text: [
      [
        "Chandra è impulsiva e ha un fuoco che fatica a tenere a bada. Da bambina, su Kaladesh, sta per essere giustiziata dai soldati del Consolato: crede di aver perso la madre e in quel momento la sua **scintilla** si accende, portandola via dal suo mondo.",
        "Chandra is impulsive, with a fire she can barely keep in check. As a child on Kaladesh she is about to be executed by Consulate soldiers: believing her mother is dead, her **spark** ignites at that moment and carries her away from her world.",
      ],
      [
        "Cresce tra i monaci piromanti di Regatha, poi entra nelle **Sentinelle** con Jace, Gideon e Nissa. Combatte per proteggere il Multiverso, anche quando il carattere le gioca contro.",
        "She grows up among the pyromancer monks of Regatha, then joins the **Gatewatch** with Jace, Gideon and Nissa. She fights to protect the Multiverse, even when her temper works against her.",
      ],
    ],
    moments: [
      { year: "2007", where: ["Lorwyn", "Lorwyn"], what: ["Prima carta: Chandra Nalaar", "First card: Chandra Nalaar"] },
      { year: "2015", where: ["Magic Origins", "Magic Origins"], what: ["La sua storia d'origine", "Her origin story"] },
      { year: "2016", where: ["Kaladesh", "Kaladesh"], what: ["Torna a casa e ritrova la madre", "Returns home and finds her mother"] },
      { year: "2019", where: ["War of the Spark", "War of the Spark"], what: ["Combatte Bolas su Ravnica", "Fights Bolas on Ravnica"] },
      { year: "2023", where: ["March of the Machine", "March of the Machine"], what: ["Resiste all'invasione phyrexiana", "Stands against the Phyrexian invasion"] },
    ],
  },
  {
    id: "jace",
    name: "Jace",
    full: "Jace Beleren",
    subtype: "Jace",
    colors: "U",
    title: ["Mago della mente", "Mind mage"],
    home: "",
    homeName: ["Vryn", "Vryn"],
    group: ["Sentinelle", "Gatewatch"],
    art: { set: "wwk", num: "31" },
    text: [
      [
        "Jace è un telepate: legge, cancella e riscrive i pensieri. Brillante e curioso, ha però un passato pieno di vuoti, perché da ragazzo qualcuno ha manipolato la sua memoria.",
        "Jace is a telepath: he reads, erases and rewrites thoughts. Brilliant and curious, his past is full of gaps, because someone tampered with his memory when he was young.",
      ],
      [
        "Su Ravnica diventa il **Patto delle Gilde Vivente**, l'arbitro magico tra le dieci gilde. Fonda le **Sentinelle** e prova sempre a risolvere i problemi con la testa prima che con la forza.",
        "On Ravnica he becomes the **Living Guildpact**, the magical arbiter of the ten guilds. He founds the **Gatewatch** and always tries to solve problems with his mind before using force.",
      ],
    ],
    moments: [
      { year: "2007", where: ["Lorwyn", "Lorwyn"], what: ["Prima carta: Jace Beleren", "First card: Jace Beleren"] },
      { year: "2013", where: ["Dragon's Maze", "Dragon's Maze"], what: ["Diventa il Patto delle Gilde Vivente", "Becomes the Living Guildpact"] },
      { year: "2017", where: ["Ixalan", "Ixalan"], what: ["Perde la memoria e incontra Vraska", "Loses his memory and meets Vraska"] },
      { year: "2023", where: ["Phyrexia: All Will Be One", "Phyrexia: All Will Be One"], what: ["Viene catturato e trasformato dai phyrexiani", "Is captured and transformed by Phyrexia"] },
    ],
  },
  {
    id: "liliana",
    name: "Liliana",
    full: "Liliana Vess",
    subtype: "Liliana",
    colors: "B",
    title: ["Negromante", "Necromancer"],
    home: "dominaria",
    homeName: ["Dominaria", "Dominaria"],
    art: { set: "isd", num: "105" },
    text: [
      [
        "Liliana è una negromante di Dominaria, ambiziosa e affascinante. Per restare giovane e potente stringe un patto con **quattro demoni**, che però si prendono la sua anima in cambio.",
        "Liliana is a necromancer from Dominaria, ambitious and charming. To stay young and powerful she makes a pact with **four demons**, who claim her soul in return.",
      ],
      [
        "Passa anni a eliminarli uno a uno, alleandosi con chiunque le serva, perfino con le Sentinelle. Lavora per Nicol Bolas, ma nel momento decisivo della Guerra della Scintilla gli si ribella.",
        "She spends years destroying them one by one, allying with anyone useful, even the Gatewatch. She works for Nicol Bolas, but at the decisive moment of the War of the Spark she turns against him.",
      ],
    ],
    moments: [
      { year: "2007", where: ["Lorwyn", "Lorwyn"], what: ["Prima carta: Liliana Vess", "First card: Liliana Vess"] },
      { year: "2011", where: ["Innistrad", "Innistrad"], what: ["Caccia i demoni su Innistrad", "Hunts her demons on Innistrad"] },
      { year: "2017", where: ["Amonkhet", "Amonkhet"], what: ["Elimina altri due demoni", "Destroys two more demons"] },
      { year: "2018", where: ["Dominaria", "Dominaria"], what: ["Si libera dell'ultimo patto", "Frees herself from the last pact"] },
      { year: "2019", where: ["War of the Spark", "War of the Spark"], what: ["Si ribella a Bolas", "Turns against Bolas"] },
    ],
  },
  {
    id: "gideon",
    name: "Gideon",
    full: "Gideon Jura",
    subtype: "Gideon",
    colors: "W",
    title: ["Soldato e protettore", "Soldier and protector"],
    home: "theros",
    homeName: ["Theros", "Theros"],
    group: ["Sentinelle", "Gatewatch"],
    art: { set: "bfz", num: "29" },
    text: [
      [
        "Gideon nasce su Theros con il nome di **Kytheon**. La sua magia lo rende invulnerabile, ma da ragazzo un suo errore costa la vita ai suoi amici, e da allora vive per proteggere gli altri.",
        "Gideon is born on Theros as **Kytheon**. His magic makes him invulnerable, but as a young man a mistake of his costs his friends their lives, and ever since he lives to protect others.",
      ],
      [
        "Diventa un ufficiale della Legione Boros su Ravnica e l'anima delle **Sentinelle**. Muore nella Guerra della Scintilla per salvare Liliana.",
        "He becomes an officer of the Boros Legion on Ravnica and the heart of the **Gatewatch**. He dies in the War of the Spark saving Liliana.",
      ],
    ],
    moments: [
      { year: "2010", where: ["Rise of the Eldrazi", "Rise of the Eldrazi"], what: ["Prima carta: Gideon Jura", "First card: Gideon Jura"] },
      { year: "2015", where: ["Battle for Zendikar", "Battle for Zendikar"], what: ["Guida la difesa di Zendikar", "Leads the defense of Zendikar"] },
      { year: "2016", where: ["Oath of the Gatewatch", "Oath of the Gatewatch"], what: ["Fonda le Sentinelle", "Founds the Gatewatch"] },
      { year: "2019", where: ["War of the Spark", "War of the Spark"], what: ["Si sacrifica per Liliana", "Sacrifices himself for Liliana"] },
    ],
  },
  {
    id: "nissa",
    name: "Nissa",
    full: "Nissa Revane",
    subtype: "Nissa",
    colors: "G",
    title: ["Animista elfa", "Elf animist"],
    home: "zendikar",
    homeName: ["Zendikar", "Zendikar"],
    group: ["Sentinelle", "Gatewatch"],
    art: { set: "war", num: "169" },
    text: [
      [
        "Nissa è un'elfa di Zendikar che sente l'anima del suo mondo e può risvegliare la terra stessa. Da giovane, credendo di fare la cosa giusta, contribuisce a liberare gli Eldrazi.",
        "Nissa is an elf from Zendikar who can feel the soul of her world and awaken the land itself. When young, believing she is doing the right thing, she helps free the Eldrazi.",
      ],
      [
        "Per rimediare si unisce alle **Sentinelle**. Parla poco e si fida a fatica, ma la sua magia della natura è tra le più forti del Multiverso.",
        "To make amends she joins the **Gatewatch**. She says little and trusts slowly, but her nature magic is among the strongest in the Multiverse.",
      ],
    ],
    moments: [
      { year: "2009", where: ["Zendikar", "Zendikar"], what: ["Prima carta: Nissa Revane", "First card: Nissa Revane"] },
      { year: "2016", where: ["Oath of the Gatewatch", "Oath of the Gatewatch"], what: ["Aiuta a distruggere due titani Eldrazi", "Helps destroy two Eldrazi titans"] },
      { year: "2019", where: ["War of the Spark", "War of the Spark"], what: ["Combatte su Ravnica", "Fights on Ravnica"] },
      { year: "2023", where: ["March of the Machine", "March of the Machine"], what: ["Viene trasformata dai phyrexiani", "Is transformed by Phyrexia"] },
    ],
  },
  {
    id: "ajani",
    name: "Ajani",
    full: "Ajani Goldmane",
    subtype: "Ajani",
    colors: "GW",
    title: ["Leonin guaritore", "Leonin healer"],
    home: "",
    homeName: ["Alara (Naya)", "Alara (Naya)"],
    art: { set: "lrw", num: "1" },
    text: [
      [
        "Ajani è un leonin, un uomo-leone, del frammento di Naya su Alara. Quando il fratello Jazal viene ucciso, la rabbia accende la sua scintilla; col tempo diventa una guida calma e saggia per gli altri planeswalker.",
        "Ajani is a leonin, a lion-man, from the shard of Naya on Alara. When his brother Jazal is murdered, rage ignites his spark; over time he becomes a calm, wise guide for other planeswalkers.",
      ],
      [
        "Durante l'invasione phyrexiana viene catturato e trasformato in un traditore che inganna i suoi amici, finché non viene salvato alla fine della guerra.",
        "During the Phyrexian invasion he is captured and turned into a traitor who deceives his friends, until he is saved at the end of the war.",
      ],
    ],
    moments: [
      { year: "2007", where: ["Lorwyn", "Lorwyn"], what: ["Prima carta: Ajani Goldmane", "First card: Ajani Goldmane"] },
      { year: "2008", where: ["Shards of Alara", "Shards of Alara"], what: ["Cerca chi ha ucciso il fratello", "Hunts his brother's killer"] },
      { year: "2022", where: ["Dominaria United", "Dominaria United"], what: ["Si scopre che è stato trasformato", "Is revealed as compleated"] },
      { year: "2023", where: ["March of the Machine", "March of the Machine"], what: ["Torna se stesso", "Becomes himself again"] },
    ],
  },
  {
    id: "teferi",
    name: "Teferi",
    full: "Teferi",
    subtype: "Teferi",
    colors: "WU",
    title: ["Mago del tempo", "Time mage"],
    home: "dominaria",
    homeName: ["Dominaria (Zhalfir)", "Dominaria (Zhalfir)"],
    art: { set: "dom", num: "207" },
    text: [
      [
        "Teferi è un mago del tempo di Zhalfir, su Dominaria, studente distratto dell'Accademia di Tolaria fondata da Urza. Per salvare la sua patria la fa sparire «fuori dal tempo», e il suo popolo resta perso per secoli.",
        "Teferi is a time mage from Zhalfir on Dominaria, once a distracted student at Urza's Tolarian Academy. To save his homeland he phases it “out of time”, and his people stay lost for centuries.",
      ],
      [
        "Durante la crisi della Spirale Temporale rinuncia alla sua scintilla per chiudere una frattura nel tempo. Anni dopo la ritrova e gioca un ruolo chiave contro Phyrexia.",
        "During the Time Spiral crisis he gives up his spark to seal a rift in time. Years later he regains it and plays a key role against Phyrexia.",
      ],
    ],
    moments: [
      { year: "1996", where: ["Mirage", "Mirage"], what: ["Prima apparizione come carta", "First appearance on a card"] },
      { year: "2006", where: ["Time Spiral", "Time Spiral"], what: ["Rinuncia alla scintilla", "Gives up his spark"] },
      { year: "2018", where: ["Dominaria", "Dominaria"], what: ["Eroe di Dominaria", "Hero of Dominaria"] },
      { year: "2023", where: ["March of the Machine", "March of the Machine"], what: ["Zhalfir torna nel mondo", "Zhalfir returns to the world"] },
    ],
  },
  {
    id: "karn",
    name: "Karn",
    full: "Karn",
    subtype: "Karn",
    colors: "",
    title: ["Golem d'argento", "Silver golem"],
    home: "dominaria",
    homeName: ["Dominaria", "Dominaria"],
    art: { set: "nph", num: "1" },
    text: [
      [
        "Karn è un golem d'argento costruito da **Urza** per viaggiare nel tempo. Gentile e pacifista, fa parte dell'equipaggio della nave volante **Weatherlight** e alla fine della prima invasione phyrexiana diventa planeswalker.",
        "Karn is a silver golem built by **Urza** to travel through time. Gentle and peaceful, he serves on the flying ship **Weatherlight** and becomes a planeswalker at the end of the first Phyrexian invasion.",
      ],
      [
        "Crea il piano di metallo **Mirrodin**, ma senza saperlo ci porta l'olio phyrexiano che lo trasformerà in Nuova Phyrexia. Da allora passa la vita a cercare di rimediare.",
        "He creates the metal plane **Mirrodin**, but unknowingly brings the Phyrexian oil that will turn it into New Phyrexia. Since then he has spent his life trying to make amends.",
      ],
    ],
    moments: [
      { year: "1998", where: ["Urza's Saga", "Urza's Saga"], what: ["Prima carta: Karn, Silver Golem", "First card: Karn, Silver Golem"] },
      { year: "2003", where: ["Mirrodin", "Mirrodin"], what: ["Il piano che ha creato", "The plane he created"] },
      { year: "2011", where: ["New Phyrexia", "New Phyrexia"], what: ["Liberato dai phyrexiani", "Freed from Phyrexia"] },
      { year: "2022", where: ["The Brothers' War", "The Brothers' War"], what: ["Viaggia nel passato di Urza", "Travels to Urza's past"] },
    ],
  },
  {
    id: "elspeth",
    name: "Elspeth",
    full: "Elspeth Tirel",
    subtype: "Elspeth",
    colors: "W",
    title: ["Cavaliere errante", "Knight-errant"],
    home: "",
    homeName: ["un piano conquistato da Phyrexia", "a plane conquered by Phyrexia"],
    art: { set: "ths", num: "9" },
    text: [
      [
        "Elspeth cresce in un campo di prigionia phyrexiano e da allora non ha mai smesso di combattere Phyrexia. Cerca un luogo dove poter finalmente vivere in pace.",
        "Elspeth grows up in a Phyrexian prison camp and has never stopped fighting Phyrexia since. She searches for a place where she can finally live in peace.",
      ],
      [
        "Crede di averlo trovato su Theros, ma il dio del sole la tradisce e la uccide. Riesce a fuggire dagli Inferi e torna per guidare l'ultima battaglia contro Elesh Norn.",
        "She thinks she has found it on Theros, but the sun god betrays and kills her. She escapes the Underworld and returns to lead the final battle against Elesh Norn.",
      ],
    ],
    moments: [
      { year: "2008", where: ["Shards of Alara", "Shards of Alara"], what: ["Prima carta: Elspeth, Knight-Errant", "First card: Elspeth, Knight-Errant"] },
      { year: "2011", where: ["Mirrodin Besieged", "Mirrodin Besieged"], what: ["Difende Mirrodin", "Defends Mirrodin"] },
      { year: "2014", where: ["Journey into Nyx", "Journey into Nyx"], what: ["Muore su Theros", "Dies on Theros"] },
      { year: "2020", where: ["Theros Beyond Death", "Theros Beyond Death"], what: ["Fugge dagli Inferi", "Escapes the Underworld"] },
      { year: "2023", where: ["March of the Machine", "March of the Machine"], what: ["Affronta Elesh Norn", "Confronts Elesh Norn"] },
    ],
  },
  {
    id: "sorin",
    name: "Sorin",
    full: "Sorin Markov",
    subtype: "Sorin",
    colors: "WB",
    title: ["Vampiro antico", "Ancient vampire"],
    home: "innistrad",
    homeName: ["Innistrad", "Innistrad"],
    art: { set: "dka", num: "142" },
    text: [
      [
        "Sorin è un vampiro di Innistrad vecchio di migliaia di anni. Con Ugin e Nahiri ha imprigionato gli **Eldrazi** su Zendikar, e per proteggere gli umani del suo mondo ha creato l'angelo **Avacyn**.",
        "Sorin is a vampire of Innistrad thousands of years old. With Ugin and Nahiri he imprisoned the **Eldrazi** on Zendikar, and to protect the humans of his world he created the angel **Avacyn**.",
      ],
      [
        "Freddo e calcolatore, non è un eroe, ma quando il Multiverso è in pericolo di solito sceglie la parte giusta, a modo suo.",
        "Cold and calculating, he is no hero, but when the Multiverse is in danger he usually picks the right side, in his own way.",
      ],
    ],
    moments: [
      { year: "2009", where: ["Zendikar", "Zendikar"], what: ["Prima carta: Sorin Markov", "First card: Sorin Markov"] },
      { year: "2012", where: ["Avacyn Restored", "Avacyn Restored"], what: ["Avacyn torna libera", "Avacyn is set free"] },
      { year: "2016", where: ["Shadows over Innistrad", "Shadows over Innistrad"], what: ["Nahiri si vendica di lui", "Nahiri takes revenge on him"] },
      { year: "2021", where: ["Innistrad: Crimson Vow", "Innistrad: Crimson Vow"], what: ["Le nozze di sangue", "The blood wedding"] },
    ],
  },
  {
    id: "bolas",
    name: "Nicol Bolas",
    full: "Nicol Bolas",
    subtype: "Bolas",
    colors: "UBR",
    title: ["Drago Antico", "Elder Dragon"],
    home: "",
    homeName: ["Dominaria", "Dominaria"],
    art: { set: "war", num: "207" },
    text: [
      [
        "Nicol Bolas è un drago antico, uno dei primi planeswalker e il più grande manipolatore del Multiverso. Quando il Mending riduce il suo potere, passa secoli a tramare per tornare un dio.",
        "Nicol Bolas is an ancient dragon, one of the first planeswalkers and the greatest manipulator in the Multiverse. When the Mending reduces his power, he spends centuries scheming to become a god again.",
      ],
      [
        "Il suo piano più grande è la **Guerra della Scintilla**: attira centinaia di planeswalker su Ravnica per rubare le loro scintille. Viene sconfitto e rinchiuso dal fratello gemello **Ugin**.",
        "His greatest scheme is the **War of the Spark**: he lures hundreds of planeswalkers to Ravnica to steal their sparks. He is defeated and imprisoned by his twin brother **Ugin**.",
      ],
    ],
    moments: [
      { year: "1994", where: ["Legends", "Legends"], what: ["Prima carta: Nicol Bolas", "First card: Nicol Bolas"] },
      { year: "2008", where: ["Shards of Alara", "Shards of Alara"], what: ["Riunisce i frammenti di Alara", "Merges the shards of Alara"] },
      { year: "2017", where: ["Amonkhet", "Amonkhet"], what: ["Il Dio-Faraone", "The God-Pharaoh"] },
      { year: "2019", where: ["War of the Spark", "War of the Spark"], what: ["Sconfitto e imprigionato", "Defeated and imprisoned"] },
    ],
  },
  {
    id: "ugin",
    name: "Ugin",
    full: "Ugin",
    subtype: "Ugin",
    colors: "",
    title: ["Drago Spirito", "Spirit Dragon"],
    home: "tarkir",
    homeName: ["Tarkir", "Tarkir"],
    art: { set: "frf", num: "1" },
    text: [
      [
        "Ugin è un drago antico, gemello di Nicol Bolas, saggio e paziente. Studia le forze nascoste del Multiverso e conosce gli **Eldrazi** meglio di chiunque altro: è lui che ha ideato la loro prigione su Zendikar.",
        "Ugin is an ancient dragon, Nicol Bolas's twin, wise and patient. He studies the hidden forces of the Multiverse and knows the **Eldrazi** better than anyone: he designed their prison on Zendikar.",
      ],
      [
        "Bolas lo uccide su Tarkir, ma Sarkhan Vol cambia la storia e lo salva. Alla fine della Guerra della Scintilla è Ugin a sconfiggere il fratello.",
        "Bolas kills him on Tarkir, but Sarkhan Vol changes history and saves him. At the end of the War of the Spark it is Ugin who defeats his brother.",
      ],
    ],
    moments: [
      { year: "2015", where: ["Fate Reforged", "Fate Reforged"], what: ["Prima carta: Ugin, the Spirit Dragon", "First card: Ugin, the Spirit Dragon"] },
      { year: "2015", where: ["Battle for Zendikar", "Battle for Zendikar"], what: ["Torna per gli Eldrazi", "Returns for the Eldrazi"] },
      { year: "2019", where: ["War of the Spark", "War of the Spark"], what: ["Sconfigge Bolas", "Defeats Bolas"] },
    ],
  },
  {
    id: "sarkhan",
    name: "Sarkhan",
    full: "Sarkhan Vol",
    subtype: "Sarkhan",
    colors: "R",
    title: ["Sciamano dei draghi", "Dragon shaman"],
    home: "tarkir",
    homeName: ["Tarkir", "Tarkir"],
    art: { set: "ala", num: "191" },
    text: [
      [
        "Sarkhan è un guerriero di Tarkir ossessionato dai **draghi**, che nel suo mondo sono estinti. Per anni serve Nicol Bolas, il drago più grande che abbia mai visto, e la sua mente ne esce a pezzi.",
        "Sarkhan is a warrior from Tarkir obsessed with **dragons**, which are extinct on his world. For years he serves Nicol Bolas, the greatest dragon he has ever seen, and his mind is shattered by it.",
      ],
      [
        "Guidato dalla voce di Ugin torna indietro nel tempo e salva il Drago Spirito: così Tarkir diventa un mondo dominato dai draghi.",
        "Guided by Ugin's voice he travels back in time and saves the Spirit Dragon: thus Tarkir becomes a world ruled by dragons.",
      ],
    ],
    moments: [
      { year: "2008", where: ["Shards of Alara", "Shards of Alara"], what: ["Prima carta: Sarkhan Vol", "First card: Sarkhan Vol"] },
      { year: "2015", where: ["Fate Reforged", "Fate Reforged"], what: ["Salva Ugin nel passato", "Saves Ugin in the past"] },
      { year: "2015", where: ["Dragons of Tarkir", "Dragons of Tarkir"], what: ["Il Tarkir dei draghi", "The Tarkir of dragons"] },
      { year: "2019", where: ["War of the Spark", "War of the Spark"], what: ["Su Ravnica, al servizio di Bolas", "On Ravnica, serving Bolas"] },
    ],
  },
  {
    id: "kaya",
    name: "Kaya",
    full: "Kaya",
    subtype: "Kaya",
    colors: "WB",
    title: ["Assassina di fantasmi", "Ghost assassin"],
    home: "",
    homeName: ["Tolvada", "Tolvada"],
    art: { set: "cn2", num: "75" },
    text: [
      [
        "Kaya è una planeswalker che può diventare intangibile come uno spettro e toccare ciò che è incorporeo. Per questo fa l'**assassina di fantasmi**, a pagamento.",
        "Kaya is a planeswalker who can become intangible like a ghost and touch what has no body. That is why she works as a **ghost assassin**, for hire.",
      ],
      [
        "Su Ravnica uccide i fantasmi che controllavano la gilda Orzhov e ne diventa la capo: un lavoro che non voleva e che la tiene legata alla città durante la Guerra della Scintilla.",
        "On Ravnica she kills the ghosts who controlled the Orzhov guild and becomes its leader: a job she never wanted, which ties her to the city during the War of the Spark.",
      ],
    ],
    moments: [
      { year: "2016", where: ["Conspiracy: Take the Crown", "Conspiracy: Take the Crown"], what: ["Prima carta: Kaya, Ghost Assassin", "First card: Kaya, Ghost Assassin"] },
      { year: "2019", where: ["Ravnica Allegiance", "Ravnica Allegiance"], what: ["Guida la gilda Orzhov", "Leads the Orzhov guild"] },
      { year: "2019", where: ["War of the Spark", "War of the Spark"], what: ["Difende Ravnica", "Defends Ravnica"] },
      { year: "2023", where: ["Phyrexia: All Will Be One", "Phyrexia: All Will Be One"], what: ["Nella missione su Nuova Phyrexia", "On the mission to New Phyrexia"] },
    ],
  },
  {
    id: "vraska",
    name: "Vraska",
    full: "Vraska",
    subtype: "Vraska",
    colors: "BG",
    title: ["Regina gorgone", "Gorgon queen"],
    home: "ravnica",
    homeName: ["Ravnica", "Ravnica"],
    art: { set: "grn", num: "213" },
    text: [
      [
        "Vraska è una gorgone di Ravnica: con lo sguardo trasforma le persone in pietra. Cresciuta tra i reietti della gilda **Golgari**, sogna di dare una casa e un rispetto a chi vive nei sotterranei.",
        "Vraska is a gorgon from Ravnica: her gaze turns people to stone. Raised among the outcasts of the **Golgari** guild, she dreams of giving a home and respect to those who live underground.",
      ],
      [
        "Su Ixalan diventa capitana pirata e stringe un legame con Jace. Tornata a Ravnica diventa regina dei Golgari.",
        "On Ixalan she becomes a pirate captain and forms a bond with Jace. Back on Ravnica she becomes queen of the Golgari.",
      ],
    ],
    moments: [
      { year: "2012", where: ["Return to Ravnica", "Return to Ravnica"], what: ["Prima carta: Vraska the Unseen", "First card: Vraska the Unseen"] },
      { year: "2017", where: ["Ixalan", "Ixalan"], what: ["Capitana pirata con Jace", "Pirate captain with Jace"] },
      { year: "2018", where: ["Guilds of Ravnica", "Guilds of Ravnica"], what: ["Regina dei Golgari", "Queen of the Golgari"] },
      { year: "2023", where: ["Phyrexia: All Will Be One", "Phyrexia: All Will Be One"], what: ["Viene trasformata dai phyrexiani", "Is transformed by Phyrexia"] },
    ],
  },
];

export const SAGAS: Saga[] = [
  {
    id: "fratelli",
    title: ["La guerra dei fratelli", "The Brothers' War"],
    sub: ["Urza e Mishra distruggono un continente", "Urza and Mishra destroy a continent"],
    years: ["Antichità", "Ancient times"],
    art: { set: "bro", num: "238" },
    planes: ["dominaria"],
    walkers: ["karn"],
    chapters: [
      {
        id: "fratelli-1",
        title: ["Due fratelli e una pietra", "Two brothers and a stone"],
        text: [
          [
            "Urza e Mishra sono due fratelli geniali, allievi di un'archeologa. Nelle grotte di Koilos trovano un'antica **pietra di potere** degli antichi Thran: la pietra si spezza in due e ognuno ne tiene metà.",
            "Urza and Mishra are two brilliant brothers, apprentices of an archaeologist. In the caves of Koilos they find an ancient **power stone** of the Thran: it splits in two and each keeps one half.",
          ],
          [
            "Da quel giorno la rivalità tra loro diventa odio.",
            "From that day their rivalry turns into hatred.",
          ],
        ],
        sets: ["atq", "bro"],
      },
      {
        id: "fratelli-2",
        title: ["Una guerra di macchine", "A war of machines"],
        text: [
          [
            "I fratelli costruiscono eserciti di macchine e combattono per decenni sul continente di Terisiare. Per avere materiali distruggono foreste e città, compresa l'antica foresta di **Argoth**.",
            "The brothers build armies of machines and fight for decades across the continent of Terisiare. To get materials they destroy forests and cities, including the ancient forest of **Argoth**.",
          ],
          [
            "Senza saperlo, Mishra si allea con **Phyrexia**, che lo trasforma poco alla volta.",
            "Without realizing it, Mishra allies with **Phyrexia**, which slowly transforms him.",
          ],
        ],
        sets: ["atq", "bro"],
      },
      {
        id: "fratelli-3",
        title: ["Lo Sylex", "The Sylex"],
        text: [
          [
            "Per fermare la guerra Urza usa un antico artefatto, il **Golgothian Sylex**. L'esplosione distrugge Terisiare e uccide Mishra, ma dà inizio a una lunghissima era glaciale.",
            "To end the war Urza uses an ancient artifact, the **Golgothian Sylex**. The blast destroys Terisiare and kills Mishra, but it begins a long ice age.",
          ],
          [
            "Dal dolore, la **scintilla** di Urza si accende: diventa planeswalker e capisce che il vero nemico è Phyrexia.",
            "From the pain, Urza's **spark** ignites: he becomes a planeswalker and realizes the true enemy is Phyrexia.",
          ],
        ],
        sets: ["atq", "bro"],
      },
    ],
  },
  {
    id: "invasione",
    title: ["La prima invasione", "The first invasion"],
    sub: ["Phyrexia attacca Dominaria", "Phyrexia attacks Dominaria"],
    years: ["Edizioni 1997-2001", "Sets 1997-2001"],
    art: { set: "inv", num: "178" },
    planes: ["dominaria"],
    walkers: ["karn", "teferi"],
    chapters: [
      {
        id: "invasione-1",
        title: ["Il piano di Urza", "Urza's plan"],
        text: [
          [
            "Per migliaia di anni Urza prepara Dominaria all'attacco di Phyrexia. Fonda l'**Accademia di Tolaria**, sperimenta con il tempo e costruisce la nave volante **Weatherlight** e il golem Karn.",
            "For thousands of years Urza prepares Dominaria for Phyrexia's attack. He founds the **Tolarian Academy**, experiments with time and builds the flying ship **Weatherlight** and the golem Karn.",
          ],
        ],
        sets: ["usg", "ulg", "uds"],
      },
      {
        id: "invasione-2",
        title: ["La Weatherlight", "The Weatherlight"],
        text: [
          [
            "L'erede del piano di Urza è **Gerrard**. Con l'equipaggio della Weatherlight viaggia fino a **Rath**, un piano artificiale di Phyrexia, per salvare la sua amata Hanna e raccogliere i pezzi dell'arma finale, l'**Eredità**.",
            "The heir to Urza's plan is **Gerrard**. With the Weatherlight crew he travels to **Rath**, an artificial plane made by Phyrexia, to rescue his beloved Hanna and gather the pieces of the final weapon, the **Legacy**.",
          ],
        ],
        sets: ["wth", "tmp"],
      },
      {
        id: "invasione-3",
        title: ["L'invasione", "Invasion"],
        text: [
          [
            "Phyrexia attacca Dominaria da ogni lato: Rath viene sovrapposto al piano e porta con sé eserciti interi. I popoli di Dominaria, divisi da secoli, devono combattere insieme.",
            "Phyrexia attacks Dominaria from every side: Rath is overlaid onto the plane, bringing entire armies. The peoples of Dominaria, divided for centuries, must fight together.",
          ],
        ],
        sets: ["inv", "pls"],
      },
      {
        id: "invasione-4",
        title: ["Apocalisse", "Apocalypse"],
        text: [
          [
            "Nella battaglia finale Gerrard affronta il dio di Phyrexia, **Yawgmoth**. Urza muore, ma l'arma dell'Eredità si attiva e Phyrexia viene sconfitta. Karn, che ne era il cuore, diventa planeswalker.",
            "In the final battle Gerrard confronts Phyrexia's god, **Yawgmoth**. Urza dies, but the Legacy weapon activates and Phyrexia is defeated. Karn, its heart, becomes a planeswalker.",
          ],
        ],
        sets: ["apc"],
      },
    ],
  },
  {
    id: "spirale",
    title: ["La Spirale Temporale", "Time Spiral"],
    sub: ["Il tempo si spezza e le scintille cambiano", "Time breaks and sparks change"],
    years: ["Edizioni 2006-2007", "Sets 2006-2007"],
    art: { set: "fut", num: "46" },
    planes: ["dominaria"],
    walkers: ["teferi", "karn"],
    chapters: [
      {
        id: "spirale-1",
        title: ["Un mondo ferito", "A wounded world"],
        text: [
          [
            "Secoli di catastrofi hanno aperto **fratture nel tempo** su Dominaria. Passato, presente e futuri possibili si mescolano, e le fratture minacciano di distruggere il piano e poi tutto il Multiverso.",
            "Centuries of catastrophes have opened **rifts in time** on Dominaria. Past, present and possible futures mix together, and the rifts threaten to destroy the plane and then the whole Multiverse.",
          ],
        ],
        sets: ["tsp"],
      },
      {
        id: "spirale-2",
        title: ["Chiudere le fratture", "Sealing the rifts"],
        text: [
          [
            "Teferi, Jhoira, il giovane Venser e altri planeswalker cercano di chiudere le fratture una dopo l'altra. Ognuna costa moltissimo: chi la chiude spesso deve dare la vita o la propria scintilla.",
            "Teferi, Jhoira, young Venser and other planeswalkers try to seal the rifts one by one. Each costs dearly: whoever seals one often has to give up their life or their spark.",
          ],
        ],
        sets: ["plc", "fut"],
      },
      {
        id: "spirale-3",
        title: ["Il Mending", "The Mending"],
        text: [
          [
            "Quando l'ultima frattura viene chiusa il Multiverso cambia: i planeswalker non sono più esseri quasi divini e immortali, ma persone potenti che possono ferirsi e morire. Da qui nascono le carte **planeswalker** che conosciamo, a partire da Lorwyn.",
            "When the last rift is sealed the Multiverse changes: planeswalkers are no longer near-divine immortals, but powerful people who can be hurt and die. This gives birth to the **planeswalker** cards we know, starting with Lorwyn.",
          ],
        ],
        sets: ["fut", "lrw"],
      },
    ],
  },
  {
    id: "eldrazi",
    title: ["Il ritorno degli Eldrazi", "Return of the Eldrazi"],
    sub: ["Divoratori di mondi su Zendikar e Innistrad", "World-eaters on Zendikar and Innistrad"],
    years: ["Edizioni 2009-2016", "Sets 2009-2016"],
    art: { set: "bfz", num: "15" },
    planes: ["zendikar", "innistrad"],
    walkers: ["ugin", "sorin", "nissa", "gideon", "jace", "chandra"],
    chapters: [
      {
        id: "eldrazi-1",
        title: ["La prigione degli edri", "The hedron prison"],
        text: [
          [
            "Migliaia di anni fa Ugin, Sorin e la planeswalker Nahiri imprigionano tre titani **Eldrazi** (Ulamog, Kozilek ed Emrakul) dentro Zendikar, usando una rete di pietre magiche, gli edri.",
            "Thousands of years ago Ugin, Sorin and the planeswalker Nahiri imprison three **Eldrazi** titans (Ulamog, Kozilek and Emrakul) inside Zendikar, using a web of magical stones, the hedrons.",
          ],
        ],
        sets: ["zen", "wwk"],
      },
      {
        id: "eldrazi-2",
        title: ["Il risveglio", "The rise"],
        text: [
          [
            "Nell'**Occhio di Ugin** alcuni planeswalker, tra cui Chandra, Jace e Sarkhan, rompono senza volerlo l'ultimo sigillo. Gli Eldrazi si liberano e cominciano a consumare Zendikar.",
            "At the **Eye of Ugin** a few planeswalkers, including Chandra, Jace and Sarkhan, accidentally break the last seal. The Eldrazi break free and begin consuming Zendikar.",
          ],
        ],
        sets: ["roe"],
      },
      {
        id: "eldrazi-3",
        title: ["Il giuramento", "The oath"],
        text: [
          [
            "Gideon, Jace, Nissa e Chandra si uniscono per difendere Zendikar e giurano di proteggere il Multiverso: nascono le **Sentinelle**. Insieme distruggono due titani, Ulamog e Kozilek.",
            "Gideon, Jace, Nissa and Chandra unite to defend Zendikar and swear to protect the Multiverse: the **Gatewatch** is born. Together they destroy two titans, Ulamog and Kozilek.",
          ],
        ],
        sets: ["bfz", "ogw"],
      },
      {
        id: "eldrazi-4",
        title: ["La luna di Innistrad", "The moon of Innistrad"],
        text: [
          [
            "Per vendicarsi di Sorin, Nahiri richiama il terzo titano, **Emrakul**, su Innistrad, che comincia a deformare tutto. Le Sentinelle non riescono a distruggerlo e lo rinchiudono nella luna argentea del piano.",
            "To take revenge on Sorin, Nahiri calls the third titan, **Emrakul**, to Innistrad, where it begins to warp everything. The Gatewatch cannot destroy it, so they seal it inside the plane's silver moon.",
          ],
        ],
        sets: ["soi", "emn"],
      },
    ],
  },
  {
    id: "scintilla",
    title: ["La Guerra della Scintilla", "War of the Spark"],
    sub: ["Nicol Bolas porta la guerra su Ravnica", "Nicol Bolas brings war to Ravnica"],
    years: ["Edizioni 2016-2019", "Sets 2016-2019"],
    art: { set: "war", num: "86" },
    planes: ["kaladesh", "amonkhet", "ixalan", "dominaria", "ravnica"],
    walkers: ["bolas", "gideon", "liliana", "chandra", "jace", "nissa", "ugin", "kaya", "vraska", "teferi", "sarkhan"],
    chapters: [
      {
        id: "scintilla-1",
        title: ["Il ponte di Kaladesh", "The bridge of Kaladesh"],
        text: [
          [
            "Su Kaladesh le Sentinelle aiutano gli inventori ribelli contro il Consolato. Scoprono che l'agente di Bolas, **Tezzeret**, sta costruendo un **ponte planare**: una porta che permette di viaggiare tra i mondi anche a chi non è planeswalker.",
            "On Kaladesh the Gatewatch helps rebel inventors against the Consulate. They discover that Bolas's agent, **Tezzeret**, is building a **planar bridge**: a gate that lets even non-planeswalkers travel between worlds.",
          ],
        ],
        sets: ["kld", "aer"],
      },
      {
        id: "scintilla-2",
        title: ["L'ora della devastazione", "Hour of Devastation"],
        text: [
          [
            "Le Sentinelle seguono Bolas su Amonkhet per affrontarlo, ma lui le sconfigge con facilità. Mentre fuggono, Bolas raccoglie il suo esercito di **Eterni**.",
            "The Gatewatch follows Bolas to Amonkhet to confront him, but he defeats them with ease. As they flee, Bolas gathers his army of **Eternals**.",
          ],
        ],
        sets: ["akh", "hou"],
      },
      {
        id: "scintilla-3",
        title: ["Il Sole Immortale", "The Immortal Sun"],
        text: [
          [
            "Su Ixalan, Jace e Vraska cercano il **Sole Immortale**, un artefatto che impedisce ai planeswalker di lasciare il piano in cui si trovano. Bolas lo vuole per Ravnica; i due fingono di obbedirgli.",
            "On Ixalan, Jace and Vraska seek the **Immortal Sun**, an artifact that prevents planeswalkers from leaving the plane they are on. Bolas wants it for Ravnica; the two pretend to obey him.",
          ],
        ],
        sets: ["xln", "rix"],
      },
      {
        id: "scintilla-4",
        title: ["La guerra", "The war"],
        text: [
          [
            "Bolas apre il ponte su Ravnica e manda gli Eterni a rubare le scintille dei planeswalker intrappolati dal Sole Immortale. Decine di eroi muoiono e Gideon si sacrifica per Liliana.",
            "Bolas opens the bridge onto Ravnica and sends the Eternals to steal the sparks of planeswalkers trapped by the Immortal Sun. Dozens of heroes die and Gideon sacrifices himself for Liliana.",
          ],
          [
            "Alla fine Liliana si ribella, le gilde si uniscono e **Ugin** rinchiude Bolas nel Reame della Meditazione.",
            "In the end Liliana rebels, the guilds unite and **Ugin** imprisons Bolas in the Meditation Realm.",
          ],
        ],
        sets: ["grn", "rna", "war"],
      },
    ],
  },
  {
    id: "macchine",
    title: ["L'invasione delle macchine", "March of the Machine"],
    sub: ["Phyrexia attacca tutti i piani insieme", "Phyrexia attacks every plane at once"],
    years: ["Edizioni 2022-2023", "Sets 2022-2023"],
    art: { set: "mom", num: "1" },
    planes: ["dominaria", "phyrexia"],
    walkers: ["karn", "teferi", "ajani", "elspeth", "jace", "vraska", "nissa", "kaya", "chandra"],
    chapters: [
      {
        id: "macchine-1",
        title: ["Agenti nascosti", "Sleeper agents"],
        text: [
          [
            "Su Dominaria i phyrexiani sono tornati di nascosto, sostituendo persone importanti. Si scopre che anche **Ajani** è stato trasformato: tradisce i suoi amici e porta Phyrexia nel cuore della resistenza.",
            "On Dominaria the Phyrexians have secretly returned, replacing important people. It turns out that even **Ajani** has been compleated: he betrays his friends and brings Phyrexia into the heart of the resistance.",
          ],
        ],
        sets: ["dmu", "bro"],
      },
      {
        id: "macchine-2",
        title: ["Il viaggio a Nuova Phyrexia", "The journey to New Phyrexia"],
        text: [
          [
            "Una squadra di planeswalker va su Nuova Phyrexia per fermare il piano di **Elesh Norn**. La missione fallisce: molti di loro vengono catturati e trasformati, tra cui Jace e Vraska.",
            "A team of planeswalkers travels to New Phyrexia to stop **Elesh Norn**'s plan. The mission fails: many of them are captured and compleated, including Jace and Vraska.",
          ],
        ],
        sets: ["one"],
      },
      {
        id: "macchine-3",
        title: ["L'invasione", "The invasion"],
        text: [
          [
            "Con un enorme albero di metallo, il **Realmbreaker**, Phyrexia attacca tutti i piani nello stesso momento. Ogni mondo combatte la sua battaglia, e i planeswalker si dividono per difenderli.",
            "With a huge metal tree, the **Realmbreaker**, Phyrexia attacks every plane at the same moment. Each world fights its own battle, and the planeswalkers split up to defend them.",
          ],
        ],
        sets: ["mom"],
      },
      {
        id: "macchine-4",
        title: ["Dopo la guerra", "The aftermath"],
        text: [
          [
            "Elspeth guida l'attacco finale ed Elesh Norn cade. Phyrexia viene respinta, ma il prezzo è altissimo: diversi planeswalker perdono la scintilla e il Multiverso non è più quello di prima.",
            "Elspeth leads the final assault and Elesh Norn falls. Phyrexia is driven back, but the cost is enormous: several planeswalkers lose their sparks and the Multiverse is no longer what it was.",
          ],
        ],
        sets: ["mom", "mat"],
      },
    ],
  },
];

/** Tutte le illustrazioni usate, per scaricarle in una sola richiesta. */
export function allArt(): ArtRef[] {
  return [...PLANES.map((p) => p.art), ...WALKERS.map((w) => w.art), ...SAGAS.map((s) => s.art)];
}

export const artKey = (a: ArtRef) => `${a.set}/${a.num}`;

export const planeById = (id: string) => PLANES.find((p) => p.id === id);
export const walkerById = (id: string) => WALKERS.find((w) => w.id === id);
export const sagaById = (id: string) => SAGAS.find((s) => s.id === id);

/** Piano in cui è ambientata un'edizione (per la scheda carta). */
export function planeForSet(code?: string): Plane | undefined {
  if (!code) return undefined;
  return PLANES.find((p) => p.sets.includes(code.toLowerCase()));
}

/** Capitolo di saga raccontato da un'edizione (il primo che la cita). */
export function chapterForSet(code?: string): { saga: Saga; chapter: Chapter; index: number } | undefined {
  if (!code) return undefined;
  const c = code.toLowerCase();
  for (const saga of SAGAS) {
    const index = saga.chapters.findIndex((ch) => ch.sets.includes(c));
    if (index >= 0) return { saga, chapter: saga.chapters[index], index };
  }
  return undefined;
}

/** Planeswalker di una carta, dal sottotipo ("Legendary Planeswalker — Chandra"). */
export function walkerForType(typeLine?: string): Walker | undefined {
  if (!typeLine || !/planeswalker/i.test(typeLine)) return undefined;
  const sub = typeLine.split("—")[1] ?? "";
  return WALKERS.find((w) => new RegExp(`\\b${w.subtype}\\b`, "i").test(sub));
}
