(function () {
  "use strict";

  const MAX_LABEL_LENGTH = 80;

  const MAX_PAID_LABEL_LENGTH = 300;

  const MAX_RAW_LABEL_LENGTH = 1000;

  const MAX_REMEMBERED_LABELS = 5000;

  const EMPTY_LABEL = Object.freeze({ kind: "empty", paid: false, paidRefusal: false });

  const UNKNOWN_LABEL = Object.freeze({ kind: "unknown", paid: false, paidRefusal: false });

  function wordSet(words) {
    return new Set(words.trim().split(/\s+/));
  }

  const REFUSAL_PHRASES = [
    "reject",
    "decline",
    "deny",
    "refuse",
    "disagree",
    "no thanks",
    "no, thanks",
    "no thank you",
    "don't agree",
    "do not agree",
    "do not accept",
    "don't accept",
    "do not consent",
    "don't consent",
    "without accepting",
    "without agreeing",
    "without consent",
    "opt out",
    "opt out of all",
    "ablehnen",
    "nicht zustimmen",
    "nicht akzeptieren",
    "ohne zustimmung",
    "ohne einwilligung",
    "ohne zu akzeptieren",
    "refuser",
    "je refuse",
    "rejeter",
    "je n'accepte pas",
    "continuer sans accepter",
    "rechazar",
    "denegar",
    "no acepto",
    "no aceptar",
    "continuar sin aceptar",
    "rifiuta",
    "rifiuto",
    "rifiutare",
    "non accetto",
    "continua senza accettare",
    "rejeitar",
    "recusar",
    "não aceito",
    "continuar sem aceitar",
    "weigeren",
    "afwijzen",
    "niet akkoord",
    "niet accepteren",
    "zonder te accepteren",
    "odrzuć",
    "nie zgadzam się",
    "nie akceptuję",
    "reddet",
    "kabul etmiyorum",
    "afvis",
    "avvis",
    "avvisa",
    "neka",
    "hylkää",
    "odmítnout",
    "nesouhlasím",
    "odmietnuť",
    "nesúhlasím",
    "zavrni",
    "odbij",
    "elutasítom",
    "respinge",
    "atmesti visus",
    "noraidīt visus",
    "lükka kõik tagasi",
    "απόρριψη",
    "отклонить",
    "отхвърляне",
    "відхилити",
    "すべて拒否",
    "すべて拒否する",
    "拒否",
    "拒否する",
    "同意しない",
    "全部拒绝",
    "拒绝全部",
    "拒绝所有",
    "拒绝",
    "不同意",
    "不接受",
    "全部拒絕",
    "拒絕",
    "모두 거부",
    "거부",
    "동의하지 않음",
    "từ chối",
    "tolak",
  ];

  const REFUSAL_PHRASE_RE = new RegExp(
    `(?<![\\p{L}\\p{M}\\p{N}'])(?:${REFUSAL_PHRASES.toSorted((a, b) => b.length - a.length).join("|")})(?![\\p{L}\\p{M}\\p{N}'])`,
    "gu",
  );

  const REFUSAL_FILLER_WORDS = wordSet(`
    i all any the and close continue cookie cookies optional nonessential necessary essential
    unnecessary additional except tracking
    alle alles allen optionale und weiter schließen fortfahren
    tout tous toutes les et fermer continuer
    todo todos todas las los y cerrar
    tutto tutti tutte i e chiudi
    tudo as os
    en doorgaan verdergaan
    wszystkie wszystko pliki
    tümünü hepsini tüm çerezleri
    alla kaikki vše všechny všetko všetky vse sve összes tot toate όλων
    все всё усі всі всички файлы файли semua tất cả
  `);

  const PAYMENT_STEMS = [
    "subscri\\p{L}*",
    "purchas\\p{L}*",
    "payments?",
    "pay(?:s|ing)?",
    "paid",
    "buy",
    "premium",
    "abb?on\\p{L}*",
    "acquist\\p{L}*",
    "pag(?:a|ar|are|o|amento)",
    "suscr[ií]\\p{L}*",
    "comprar?",
    "assin(?:ar|e|atura|ante)s?",
    "achet\\p{L}*",
    "achat",
    "pay(?:er|ez|ant|ante)",
    "paiement",
    "kaufen",
    "bezahl\\p{L}*",
    "zahl(?:en|ung|ungspflichtig)",
    "kostenpflichtig\\p{L}*",
    "betal\\p{L}*",
    "betaal\\p{L}*",
    "kopen",
    "zapła\\p{L}*",
    "płać",
    "płat\\p{L}*",
    "kup",
    "subskry\\p{L}*",
    "prenumer\\p{L}*",
    "abone",
    "satın al",
    "öde(?:me)?",
    "køb",
    "kjøp",
    "köp",
    "tilaa",
    "tilaus",
    "osta",
    "maksa",
    "předpl\\p{L}*",
    "predpl\\p{L}*",
    "zaplat\\p{L}*",
    "koupit",
    "kúpiť",
    "naroč\\p{L}*",
    "pretplat\\p{L}*",
    "előfizet\\p{L}*",
    "fizet\\p{L}*",
    "plăt\\p{L}*",
    "plat(?:ește|iți|i)",
    "συνδρομ\\p{L}*",
    "подпис\\p{L}*",
    "оплат\\p{L}*",
    "купить",
    "абон\\p{L}*",
    "передпл\\p{L}*",
    "đăng ký",
    "thanh toán",
    "berlangganan",
    "bayar",
  ];

  const PAYMENT_WORDING_RE = new RegExp(
    [
      `(?<![\\p{L}\\p{M}])(?:${PAYMENT_STEMS.join("|")})(?![\\p{L}\\p{M}])`,
      "購読|有料|支払|購入|订阅|訂閱|付费|付費|购买|購買|구독|결제|구매",
      "[€$£¥₺₽₩₴]\\s?\\d",
      "\\d\\s?(?:[€$£¥₺₽₩₴]|(?:zł|kr|eur|usd|gbp|chf|tl|kč|ft|lei)(?!\\p{L}))",
    ].join("|"),
    "u",
  );

  const ONLY_WORDS = wordSet(`
    only just nur uniquement seulement solo sólo soltanto apenas somente alleen tylko sadece
    yalnızca kun endast bara vain pouze jen iba только тільки
  `);
  const NECESSARY_WORDS = wordSet(`
    necessary essential required notwendig notwendige notwendigen erforderlich erforderliche
    erforderlichen essenzielle essenziellen nécessaire nécessaires essentiel essentiels
    obligatoire obligatoires necesaria necesarias necesario necesarios esencial esenciales
    necessari necessario essenziali necessário necessários essencial essenciais noodzakelijk
    noodzakelijke niezbędne konieczne gerekli zorunlu nødvendig nødvendige nödvändig nödvändiga
    välttämättömät nezbytné nevyhnutné необходимые необхідні
  `);
  const NECESSARY_FILLER_WORDS = wordSet(`
    strictly cookie cookies accept allow use continue with
    technisch akzeptieren erlauben zulassen verwenden
    les accepter autoriser aceptar las accetta i os aceitar permitir
    accepteren toestaan akceptuj pliki kabul et çerezler acceptera godta tillad hyväksy
    принять файлы
  `);
  const NECESSARY_ONLY_LABELS = new Set([
    "accept necessary",
    "accept necessary cookies",
    "accept essential",
    "accept essential cookies",
    "仅必要",
    "仅接受必要",
    "必要なもののみ",
    "필수만",
  ]);

  const SAVE_WORDS = wordSet(`
    save confirm speichern bestätigen enregistrer confirmer guardar confirmar salva conferma
    salvar opslaan bevestigen zapisz potwierdź spara bekräfta gem bekræft lagre bekreft tallenna
    vahvista uložit potvrdit kaydet onayla сохранить подтвердить 保存 저장
  `);
  const MANAGE_WORDS = wordSet(`
    manage settings preferences customize customise configure options choices adjust
    anpassen einstellungen verwalten gérer paramétrer paramètres personnaliser préférences
    gestionar configurar ajustes personalizar preferencias gestisci impostazioni personalizza
    preferenze gerir preferências definições configurações beheren instellingen voorkeuren
    aanpassen zarządzaj ustawienia preferencje hantera inställningar anpassa administrer
    indstillinger tilpas innstillinger asetukset nastavení ayarla ayarlar настройки настроить
    设置 設定 설정
  `);
  const CHOICE_FILLER_WORDS = wordSet(`
    my your the and close exit continue cookie cookies privacy choice choices selection selected
    changes settings preferences options
    meine auswahl einstellungen mes mon les et choix préférences paramètres
    mis mi selección preferencias le mie scelte preferenze minhas escolhas preferências
    mijn keuze keuzes voorkeuren selectie moje wybory ustawienia mina val inställningar
    mine valg indstillinger innstillinger valinnat asetukset tercihleri ayarları
  `);
  const MANAGE_FILLER_WORDS = new Set([
    ...CHOICE_FILLER_WORDS,
    ...wordSet("more consent change view show open see set go to individual"),
  ]);

  const PURPOSE_WORDS = wordSet(`
    marketing advertising advertisement advertisements ads analytics analytical analysis
    statistics statistical performance functional functionality personalization personalisation
    personalized personalised targeting targeted profiling tracking measurement social media
    preferences partner partners vendor vendors optional nonessential legitimate interest interests
    werbung personalisierte personalisierung statistik statistiken analyse analysen leistung
    funktional funktionale präferenzen soziale medien optionale berechtigtes interesse
    publicité publicités publicitaire publicitaires personnalisée personnalisées personnalisation
    statistique statistiques performances fonctionnel fonctionnels préférences partenaires
    réseaux sociaux intérêt légitime
    publicidad publicitarias personalizada personalización estadística estadísticas análisis
    analíticas rendimiento funcionales preferencias socios redes sociales interés legítimo
    pubblicità pubblicitari personalizzata personalizzazione statistiche statistici analisi
    prestazioni funzionali preferenze interesse legittimo
    publicidade personalização estatística estatísticas análise desempenho funcionais preferências
    parceiros redes sociais
    advertenties gepersonaliseerde personalisatie statistieken prestaties functionele voorkeuren
    reklama reklamy marketingowe statystyka statystyki statystyczne analityczne funkcjonalne
    pazarlama reklam reklamlar istatistik istatistikler
    annonser annoncer statistikk markedsføring marknadsföring markkinointi tilastot mainonta
    statistické analytické marketingové reklamní
    маркетинг реклама аналитика статистика аналітика
    マーケティング 広告 分析 統計 营销 广告 统计 行銷 廣告 마케팅 광고 분석 통계
  `);
  const NEUTRAL_WORDS = new Set([
    ...NECESSARY_FILLER_WORDS,
    ...wordSet(`
      enable activate all our and the of for to
      alle und für et de des la le pour y para e di per en voor og och ja и
      unbedingt strikt strictement estrictamente strettamente estritamente
    `),
  ]);

  const ACCEPT_PATTERNS =
    /(?<!\p{L})(accept\p{L}*|agree|allow|enable|activate|got\s*it|ok|okay|understood|verstanden|einverstanden|zustimmen|erlauben|autoriser|acept\p{L}*|accett\p{L}*|aceit\p{L}*|permitir|akzeptieren|akkoord|toestaan|zgadzam|akceptuj\p{L}*|godkänn\p{L}*|godta|hyväksy\p{L}*|kabul|принять|согласен|同意する|동의)(?!\p{L})/iu;

  function normalizeLabel(text) {
    return text
      .toLowerCase()
      .replace(/\u0307/g, "")
      .normalize("NFC")
      .replace(/’/g, "'")
      .replace(/\bnon[\s-]?(?:essential|necessary)\b/g, "nonessential")
      .replace(/[\s-]+/g, " ")
      .trim();
  }

  function labelWords(label) {
    return label.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  }

  function isRefusalLabel(label) {
    const rest = label.replace(REFUSAL_PHRASE_RE, " ");
    return rest !== label && labelWords(rest).every((word) => REFUSAL_FILLER_WORDS.has(word));
  }

  function isNecessaryOnlyLabel(label) {
    if (NECESSARY_ONLY_LABELS.has(label)) return true;
    const words = labelWords(label);
    return (
      words.some((word) => ONLY_WORDS.has(word)) &&
      words.some((word) => NECESSARY_WORDS.has(word)) &&
      words.every(
        (word) =>
          ONLY_WORDS.has(word) || NECESSARY_WORDS.has(word) || NECESSARY_FILLER_WORDS.has(word),
      )
    );
  }

  function consistsOf(label, keywords, filler) {
    const words = labelWords(label);
    return (
      words.some((word) => keywords.has(word)) &&
      words.every((word) => keywords.has(word) || filler.has(word))
    );
  }

  function isPurposeName(name) {
    return consistsOf(name, PURPOSE_WORDS, NEUTRAL_WORDS);
  }

  function isNecessaryName(name) {
    return consistsOf(name, NECESSARY_WORDS, NEUTRAL_WORDS);
  }

  function classifyLabel(label) {
    if (label.length > MAX_LABEL_LENGTH) return "unknown";
    if (isRefusalLabel(label) || isNecessaryOnlyLabel(label)) return "reject";
    if (ACCEPT_PATTERNS.test(label)) return "accept";
    if (consistsOf(label, SAVE_WORDS, CHOICE_FILLER_WORDS)) return "save";
    if (consistsOf(label, MANAGE_WORDS, MANAGE_FILLER_WORDS)) return "manage";
    return "unknown";
  }

  function describeText(text) {
    const compact = text.replace(/\s+/g, " ").trim();
    if (compact.length === 0) return EMPTY_LABEL;
    if (compact.length > MAX_PAID_LABEL_LENGTH) return UNKNOWN_LABEL;
    const label = normalizeLabel(compact);
    const paid = PAYMENT_WORDING_RE.test(label);
    return {
      kind: paid ? "unknown" : classifyLabel(label),
      paid,
      paidRefusal: paid && label.replace(REFUSAL_PHRASE_RE, "") !== label,
    };
  }

  const describedTexts = new Map();

  function describeLabel(text) {
    if (text.length > MAX_RAW_LABEL_LENGTH) return describeText(text);
    if (!describedTexts.has(text)) {
      if (describedTexts.size >= MAX_REMEMBERED_LABELS) describedTexts.clear();
      describedTexts.set(text, describeText(text));
    }
    return describedTexts.get(text);
  }

  function labelledByText(el) {
    const ids = (el.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean);
    return ids.map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
  }

  function labelsOf(el) {
    return [
      labelledByText(el),
      el.getAttribute("aria-label") || "",
      el.textContent || el.value || "",
    ].map(describeLabel);
  }

  function kindOf(recognized) {
    if (recognized.size > 1) return "conflicting";
    return [...recognized][0] ?? "unknown";
  }

  function describeControl(el) {
    const labels = labelsOf(el);
    const recognized = new Set(
      labels.map(({ kind }) => kind).filter((kind) => kind !== "unknown" && kind !== "empty"),
    );
    const paid = labels.some((label) => label.paid);
    return {
      kind: paid ? "unknown" : kindOf(recognized),
      labelled: labels.some(({ kind }) => kind !== "empty"),
      paid,
      paidRefusal: labels.some((label) => label.paidRefusal),
    };
  }

  function controlKind(el) {
    return describeControl(el).kind;
  }

  function isAlreadyOn(el) {
    return el.matches('[aria-pressed="true"], [aria-checked="true"]');
  }

  function canServeAs(el, wanted) {
    const { kind, paid } = describeControl(el);
    return !paid && [wanted, "unknown"].includes(kind);
  }

  globalThis.mirageContent.labels = {
    ACCEPT_PATTERNS,
    isNecessaryName,
    isPurposeName,
    labelledByText,
    normalizeLabel,
    isAlreadyOn,
    canServeAs,
    describeControl,
    controlKind,
  };
})();
