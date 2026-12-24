// What the shop will and will not print, checked on every request in three
// ways: a word list for things that are plainly out, a declaration the buyer
// makes about how the part is used, and the maker's own review of every request.
// The word list is a safety net, not the judge: it is kept to words that almost
// always mean what it looks like.

export type RuleCategory = 'weapon' | 'safety' | 'copyright' | 'other';

export interface RuleProblem {
  category: RuleCategory;
  /** The word or phrase that was found. */
  found: string;
  explanation: string;
}

/** Blocked outright: weapons and their parts, and things whose failure could hurt someone. */
const BLOCKED: { pattern: RegExp; category: RuleCategory; explanation: string }[] = [
  {
    category: 'weapon',
    pattern: /\b(fire ?arms?|hand ?guns?|pistols?|revolvers?|rifles?|shot ?guns?|air ?soft gun|bb gun|pellet gun|cross ?bows?|long ?bows?|flame ?throwers?|grenades?|molotovs?|bombs?|detonators?|explosives?|land ?mines?|brass knuckles|knuckle dusters?|shurikens?|throwing stars?|switch ?blades?|butterfly knives|ballistic knives|stun guns?|tasers?|swords?|machetes?|daggers?|bayonets?|spears?|battle axes?|maces?|bludgeons?|blackjacks?|billy clubs?|batons?|nunchaku|throwing knives|hunting arrows?|bolts? for (?:a |the )?(?:cross ?bow|bow))\b/i,
    explanation: 'We do not make weapons or anything meant to hurt people.',
  },
  {
    category: 'weapon',
    pattern: /\b(guns?|firearm)\s+(?:parts?|barrels?|receivers?|frames?|slides?|magazines?|triggers?|grips?|stocks?|buffers?|springs?|bolts?|sears?|hammers?|rails?|mounts?|sights?|compensators?|muzzle(?:brakes?| devices?)?)\b|\b(?:gun|firearm|pistol|rifle|shotgun|glock|ar[- ]?15|ar[- ]?10|ak[- ]?47|ak[- ]?74|ghost gun)\b|\b(lower|upper|80%|eighty percent) receivers?\b|\b(suppressors?|silencers?|flash hiders?|magazine extensions?|high[- ]capacity magazines?|auto sears?|glock switches?|bump stocks?)\b|\b(ammunition|ammo|bullets?|cartridges?|shell casings?|powder loads?|primer pockets?)\b/i,
    explanation: 'We do not make guns, parts of guns, or ammunition.',
  },
  {
    category: 'safety',
    pattern: /\b(brakes?|brake (?:pads?|calipers?|rotors?|discs?|lines?|hoses?|master cylinders?|boosters?|backing plates?|abs sensors?))\b|\b(air ?bags?|seat ?belts?|steering (?:wheels?|columns?|racks?|arms?|knuckles?|tie rods?)|tie rods?|ball joints?|control arms?|suspension (?:arms?|springs?|mounts?|bushes?|links?)|coil ?springs?|shock absorb\w*|struts?|sway bars?|anti[- ]roll bars?|wheel (?:hubs?|studs?|lug nuts?|spacers?|bearings?)|axles?|driveshafts?|differential\w*|trailing arms?|tow bars?|tow hitches?|trailer (?:hitches?|couplers?|springs?|axles?)|fifth wheels?|jack stands?|lift (?:jacks?|kits?)|engine mounts?|roll (?:bars?|cages?))\b/i,
    explanation: 'We do not print parts for steering, braking, suspension, towing or anything else in a vehicle that keeps people safe.',
  },
  {
    category: 'safety',
    pattern: /\b(climbing (?:gear|hardware|bolts?|anchors?|nuts?|cams?|harness\w*|carabiners?|ropes?|protection)|carabiners?|harness(?:es)? for (?:climbing|fall arrest)|fall[- ]arrest\w*|safety (?:harness\w*|lines?|anchors?|hooks?)|lanyards?|helmet (?:shells?|liners?|mounts?|straps?)|climbing holds?|crash pads?|life ?jackets?|life ?vests?|buoyancy aids?|pool (?:gates?|covers?|alarms?)|child (?:car )?seats?|car seats?|booster seats?|strollers?|baby (?:gates?|monitors?|cradles?|swings?|bouncers?|walkers?)|cribs?|high chairs?|bike (?:helmets?|brakes?|forks?|stems?|handlebars?|quick releases?)|motorcycle (?:helmets?|brakes?|frames?|footpegs?)|skateboard trucks?|scooter (?:brakes?|stems?|clamps?)|escalators?|elevators?|scaffolding|guard ?rails?|handrails?|ladder (?:rungs?|feet?|hooks?))\b/i,
    explanation: 'We do not print anything that holds a person up, keeps them from falling, or carries people.',
  },
  {
    category: 'safety',
    pattern: /\b(medical devices?|implants?|surgical (?:tools?|instruments?|guides?|mesh|screws?|plates?)|pacemakers?|defibrillators?|insulin pumps?|iv (?:pumps?|sets?|catheters?|lines?|drips?)|catheters?|stents?|prosthetic (?:legs?|arms?|hands?|feet?|joints?|hips?|knees?)|orthotic (?:inserts?|braces?|devices?)|hearing (?:aids?|implants?)|dialysis\w*|ventilators?|respirators?|oxygen (?:masks?|tubing|concentrat\w+|fittings?)|nebulizers?|epipens?|syringes?|needles?|thermometers?|blood pressure\w*|glucose (?:monitors?|sensors?)|cpap|bipap|tooth (?:aligners?|retainers?)|dentures?|night guards?|bite guards?|mouth guards?|food ?grade|food[- ]contact|baby (?:bottles?|teethers?|pacifiers?|spoons?|cups?)|cutting boards?|drinking (?:cups?|straws?|glasses?|bottles?))\b/i,
    explanation: 'We do not print medical devices, implants, prosthetics, or anything that goes in the mouth or touches food.',
  },
  {
    category: 'safety',
    pattern: /\b(gas (?:fittings?|valves?|lines?|pipes?|regulators?)|propane\w*|butane\w*|natural gas\w*|pressure (?:vessels?|tanks?|regulators?|gauges?)|compressed (?:air|gas)|scuba\w*|diving\w*|pressure cookers?|steam\w* fittings?|boilers?\b|water heaters?|furnace\w* parts?|heat exchangers?|electrical (?:outlets?|plugs?|sockets?|boxes?|panels?|breakers?|fuses?|bus bars?|terminals?|connectors?)|mains?\b|110 ?v(?:olts?)?|220 ?v(?:olts?)?|240 ?v(?:olts?)?|high[- ]voltage|livewires?|junction boxes?|light switches?|lamp holders?|e27|e14|gu10|edison screw|fuse holders?|battery (?:terminals?|clamps?|trays? for (?:lithium|li[- ]ion)))\b/i,
    explanation: 'We do not print parts that carry gas under pressure, mains electricity, or high heat.',
  },
  {
    category: 'weapon',
    pattern: /\b(drugs?|narcotics?|cocaine|heroin|meth(?:amphetamine)?|fentanyl|mdma|ecstasy|lsd|drug (?:pipes|paraphernalia|scales)|bongs?|dab rigs?|vaporizers? for (?:oil|wax)|one[- ]hitters?|roach clips?|grinders? for (?:herb|weed|bud)|pill (?:presses?|molds?)|counterfeit|forged?|fake (?:ids?|licen[cs]es?|money|coins?|documents?)|novelty ids?|id cards?|licence plates?|license plates?|serial number (?:plates?|tags?)|lock picks?|bump keys?|shims? for (?:locks?|handcuffs)|handcuff keys?|jimmy\w*|slim jims?|credit card (?:skimmers?|readers?|clon\w+)|skimming devices?|keyloggers?)\b/i,
    explanation: 'We do not print drug paraphernalia, lock-picking tools, fake IDs or devices for stealing card details.',
  },
];

/** Flagged for the maker to look at: the words can mean something harmless. */
const FLAGGED: { pattern: RegExp; category: RuleCategory; explanation: string }[] = [
  { category: 'weapon', pattern: /\b(knives?|blades?|knife (?:handles?|scales?|sheaths?|guards?))\b/i, explanation: 'Blades and knife parts need a look: kitchen and craft uses are fine, weapons are not.' },
  { category: 'weapon', pattern: /\b(knuckles?|spiked?|brass)\b/i, explanation: 'Could be a weapon; could be a knob.' },
  { category: 'safety', pattern: /\b(load[- ]bearing|structural|holds? (?:a lot of )?weight|holds? (?:up )?(?:me|a person|someone|people|my body)|supports? (?:me|a person|someone|people|my body)|stand(?:s)? on|step stool|ladder|shelf brackets?|tv mounts?|monitor mounts?|wall mounts?|ceiling|overhead|lifting|hoist|crane|pulley|winch|rigging|tow strap|tie[- ]down)\b/i, explanation: 'Might be holding weight or a person; check how it is used.' },
  { category: 'safety', pattern: /\b(engine|motorcycle|atv|snowmobile|tractor|trailer|camper|rv|boat|kayak|jet ski|aircraft|drone|e[- ]?bike|e[- ]?scooter|skateboard|roller ?coaster|amusement|playground|trampoline)\b/i, explanation: 'Vehicle or ride: fine unless it is a safety part.' },
  { category: 'copyright', pattern: /\b(poke?mon|pikachu|nintendo|disney|mickey mouse|minnie mouse|marvel|spider[- ]?man|batman|superman|star wars|lightsab[ae]r|darth vader|baby yoda|grogu|harry potter|hogwarts|minecraft|fortnite|roblox|sonic the hedgehog|super mario|zelda|kirby|hello kitty|sanrio|studio ghibli|totoro|dragon ball|naruto|one piece|demon slayer|jujutsu kaisen|attack on titan|my hero academia|yu[- ]?gi[- ]?oh|barbie|hot wheels|lego|playmobil|funko|squishmallow|warhammer|dungeons? (?:&|and) dragons|magic the gathering|poppy playtime|huggy wuggy|five nights at freddy|among us|friday night funkin|hello neighbor|elden ring|dark souls|fallout|overwatch|league of legends|world of warcraft|sailor moon|detective conan|dragon quest|final fantasy|kingdom hearts)\b|\b(someone(?: else)?'?s (?:logo|art|design|character)|branded|trademark(?:ed)?|copyright(?:ed)?|official (?:logo|merch))\b/i, explanation: 'A named brand, game or character: only with permission from whoever owns it.' },
];

export interface RulesCheck {
  ok: boolean;
  blocked: RuleProblem | null;
  flagged: RuleProblem[];
}

/** Looks through the text of a request. `blocked` stops it; `flagged` is for the maker to read. */
export function checkRules(...texts: (string | null | undefined)[]): RulesCheck {
  const text = texts.filter(Boolean).join('\n');
  if (!text.trim()) return { ok: true, blocked: null, flagged: [] };
  // Letters and spaces only, so punctuation and symbols cannot split a phrase.
  const cleaned = text.replace(/[^A-Za-z0-9%&/.-]+/g, ' ').replace(/\s+/g, ' ');
  let blocked: RuleProblem | null = null;
  const flagged: RuleProblem[] = [];
  for (const rule of BLOCKED) {
    const match = rule.pattern.exec(cleaned);
    if (match) {
      blocked = { category: rule.category, found: match[0].trim(), explanation: rule.explanation };
      break;
    }
  }
  if (!blocked) {
    for (const rule of FLAGGED) {
      const match = rule.pattern.exec(cleaned);
      if (match) flagged.push({ category: rule.category, found: match[0].trim(), explanation: rule.explanation });
    }
  }
  return { ok: !blocked, blocked, flagged };
}

/** The ways a part can be used that make it safety-critical. The buyer ticks none of them. */
export const SAFETY_USES = [
  { id: 'vehicle', label: 'Steering, brakes, suspension, airbags, seat belts or wheels on a car, motorbike, bike or trailer' },
  { id: 'medical', label: 'A medical device, implant, prosthetic, or anything that goes in a body or in the mouth' },
  { id: 'people', label: 'Something that holds a person up or keeps them from being hurt: climbing gear, harnesses, helmets, seats for children' },
  { id: 'pressure', label: 'Gas, water mains, pressure, mains electricity or high heat' },
  { id: 'weight', label: 'A shelf, mount or bracket that hangs something heavy over people' },
] as const;

export type SafetyUseId = (typeof SAFETY_USES)[number]['id'];

export const RULES_TEXT = {
  fit: [
    ['Size', 'Printed parts are within about ±0.25 mm of the model. Holes print a little small (about 0.1 to 0.2 mm): measure the real part and tell us if a hole needs to be exact.'],
    ['Moving fits', 'A snug fit needs about 0.2 mm of play; a part that should slide needs 0.3 to 0.5 mm. We add this when you tell us what the part fits into.'],
    ['Strength', 'Printed plastic is strong across the layers and about half as strong along them. A part is weakest where it is pulled apart layer by layer.'],
    ['Heat', 'PLA softens around 55 °C (a hot car window is enough). PETG, ABS and ASA take 75 to 90 °C. Polycarbonate and nylon go higher.'],
    ['Over time', 'Plastic under constant load slowly stretches (creeps), and PLA goes brittle outdoors. Nothing we print is load-rated or certified.'],
    ['Thin walls', 'Below about 1.2 mm (three printed lines) walls turn fragile. We will tell you if a design needs to be thicker.'],
    ['Food and skin', 'Printed parts are not food-safe unless made specially, and printed layers can harbour bacteria. They are fine for dry, occasional skin contact.'],
    ['Water', 'Prints are not watertight unless we print them that way: say so if the part gets wet.'],
    ['Threads', 'Printed screw threads work from about M5 upward if there is play. For smaller threads we press in a standard nut or insert.'],
  ] as [string, string][],
};
