/** Lists of the same length. A template takes the same entry of each, so every page is its own. */
const LISTS = {
  bike: ["Skerry", "Fjord", "Marsh", "Heron", "Lantern", "Pebble", "Drift", "Sable"],
  city: ["Odense", "Malmö", "Bremen", "Lyon", "Porto", "Ghent", "Turin", "Tallinn"],
  person: [
    "Mads Lund",
    "Sofie Krag",
    "Emre Aydin",
    "Nora Lind",
    "Paul Richter",
    "Aino Salo",
    "Hugo Martin",
    "Clara Weiss",
  ],
  month: ["January", "March", "April", "June", "July", "August", "October", "November"],
  monat: ["Januar", "März", "April", "Juni", "Juli", "August", "Oktober", "November"],
  firm: ["Norrland", "Belmonte", "Tessaro", "Okapi", "Veldhuis", "Stenberg", "Aurore", "Kiste"],
  part: ["saddle", "bell", "stand", "mudguard", "pedal", "chain", "light", "lock"],
  teil: ["Sattel", "Klingel", "Ständer", "Schutzblech", "Pedal", "Kette", "Licht", "Schloss"],
  tool: [
    "torque wrench",
    "truing stand",
    "paint booth",
    "compressor",
    "label printer",
    "band saw",
    "lifting table",
    "ultrasonic bath",
  ],
  topic: [
    "first aid",
    "forklift",
    "photography",
    "bookkeeping",
    "public speaking",
    "welding",
    "translation",
    "data protection",
  ],
  number: ["14", "27", "33", "46", "52", "68", "71", "89"],
};

/** Everyday pages of the same company. None of them answers a query of the list. */
const TEMPLATES: Array<[title: string, body: string]> = [
  [
    "{bike} launch: notes",
    "The {bike} went on sale in {month} as planned. {person} opened the evening in {city} with {number} guests. The first review praised the quiet drive and the paint.",
  ],
  [
    "{bike} specification",
    "- Wheels: 26 inches at the back\n- Width of the box: {number} cm\n- Lights: front and back, with a switch at the handlebar\n- Frame: steel, painted in {city}",
  ],
  [
    "{bike}: ideas for the next version",
    "People ask for a lower step and a wider box. {person} drew three sketches. We look at them again in {month}. Nothing is decided.",
  ],
  [
    "Test ride in {city}",
    "{person} rode the {bike} for {number} minutes through {city}. The turning circle was fine. The bell was too quiet in traffic. The next ride is in {month}.",
  ],
  [
    "Visit to {city}",
    "We met the owner of a small shop in {city}. The window shows a {bike}. They would like posters and a banner. {person} sends both by post.",
  ],
  [
    "Meeting with {firm}, {month}",
    "{firm} showed new fabrics for the rain cover. We liked the grey one. {person} asks for {number} samples and writes back in {month}.",
  ],
  [
    "Contract with {firm}",
    "{firm} cleans the building in {city} twice a week. The contract runs for one year and ends with three months of notice. {person} keeps the signed copy.",
  ],
  [
    "Office in {city}",
    "The office in {city} has {number} square metres, a kitchen and a room for bicycles. The key is with {person}. The alarm starts at 20:00.",
  ],
  [
    "Tool: {tool}",
    "The {tool} stands beside the back door. Write your name on the list before you use it. {firm} services it each {month}.",
  ],
  [
    "How to change a {part}",
    "Put the bicycle on the stand. Loosen both screws, take the old {part} off and clean the thread. Tighten the new one with {number} Nm. Ride one round in the yard.",
  ],
  [
    "Training: {topic}",
    "A course about {topic} takes place in {city} in {month}. There are {number} places. {person} collects the names. The course ends with a small test.",
  ],
  [
    "Customer story: {person}",
    "{person} takes two children and the dog to the market in {city} with a {bike}. The car was sold after {number} weeks. We may use the picture on our site.",
  ],
  [
    "Photo shoot in {city}",
    "Bring the {bike} in moss and in slate. We start at sunrise beside the canal. {person} takes the pictures. If it rains, we go to the station hall.",
  ],
  [
    "Newsletter, {month}",
    "Topics: a ride through {city}, a look into the paint shop and a recipe from {person}. {number} new readers since the last one. Send it on a Tuesday.",
  ],
  [
    "Webshop release {number}",
    "The page of the {bike} loads faster and shows larger pictures. The search box moved to the top. {person} tested it on a phone. Released in {month}.",
  ],
  [
    "Team lunch, {month}",
    "We eat at the long table at noon. {person} cooks a soup from {city}. Tell the kitchen by Wednesday if you do not eat meat.",
  ],
  [
    "Survey, {month}",
    "{number} people answered. Most of them found us through friends. They like the colours and wish for a bigger {part}. {person} has the table with all answers.",
  ],
  [
    "Insurance of the van",
    "The van with the {bike} on its side is insured with {firm}, number {number}-{number}. After an accident call them first and then {person}.",
  ],
  [
    "Colour study: {bike}",
    "We compared {number} shades under daylight. The dark green looks best next to the wooden box. {person} orders two sheets from {city}.",
  ],
  [
    "Stocktaking in {month}",
    "We count every {part} on the shelves on the last Friday of {month}. {person} prints the lists. The difference was {number} pieces last time.",
  ],
  [
    "New {part} from {firm}",
    "{firm} sent a {part} that weighs {number} grams less. It fits the {bike}. {person} rides it for a month and writes down what breaks.",
  ],
  [
    "Neighbours in {city}",
    "The bakery next door lends us its yard for the summer party. {person} thanks them with a cake. Music stops at 22:00.",
  ],
  [
    "Bike route around {city}",
    "{number} km, mostly flat, with a ferry in the middle. {person} rode it with the {bike}. The best stop is the lighthouse.",
  ],
  [
    "Phone numbers, {city}",
    "Reception {number} 20 10, warehouse {number} 20 11, {person} {number} 20 12. After 17:00 a machine answers.",
  ],
  [
    "Printer in the {city} office",
    "The printer is called {bike}. If paper is stuck, open the left flap. Toner is in the cupboard, order more from {firm}.",
  ],
  [
    "Interview with {person}",
    "{person} has been with us for {number} months and works on the {bike}. A good day starts with coffee and ends with a ride home along the water.",
  ],
  [
    "Book club, {month}",
    "This time we read a novel that plays in {city}. {person} brings {number} copies. We talk about it after work, on the roof if it is warm.",
  ],
  [
    "Garden behind the hall",
    "{person} planted tomatoes and {number} sunflowers. Water them in the evening in {month}. The hose hangs beside the {tool}.",
  ],
  [
    "Recycling with {firm}",
    "{firm} collects metal and cardboard every second Thursday. Put the boxes behind the gate in {city}. Old tyres go into the green container.",
  ],
  [
    "Film about the {bike}",
    "Two minutes, no text, music from a band from {city}. {person} cuts it until {month}. The first scene shows the box from above.",
  ],
  [
    "Name for the next bicycle",
    "Ideas so far: {bike}, {city} and {firm}. {person} checks whether the names are taken. We vote in {month}.",
  ],
  [
    "Protokoll {monat}",
    "Anwesend waren {person} und sechs andere. Der {bike} bekommt einen neuen {teil}. Das Lager wird im {monat} gestrichen. Nächstes Treffen in {city}.",
  ],
  [
    "Anleitung: {teil} wechseln",
    "Rad auf den Montageständer stellen, zwei Schrauben lösen und das alte Teil abnehmen. Danach mit {number} Nm festziehen und eine Runde im Hof fahren.",
  ],
  [
    "Besuch aus {city}",
    "Eine Schulklasse aus {city} schaut sich die Halle an. {person} zeigt den {bike} und die Lackierung. Danach gibt es Kuchen für {number} Kinder.",
  ],
  [
    "Sommerfest in {city}",
    "Wir feiern im {monat} am Wasser. {person} bringt den Grill mit, {firm} die Getränke. Bei Regen gehen wir in die Halle.",
  ],
  [
    "Notizen zum {bike}",
    "Die Farbe gefällt allen. {person} möchte den {teil} etwas höher setzen. Muster kommen im {monat} aus {city}.",
  ],
];

export const DISTRACTORS = TEMPLATES.flatMap(([title, body], template) =>
  LISTS.bike.map((_, copy) => {
    const filled = (text: string) =>
      text.replaceAll(/\{(\w+)\}/gu, (_, name: keyof typeof LISTS) => {
        // Moved on by the template, so that no two lists always go together.
        const at = name === "month" || name === "monat" ? copy + template : copy * 3 + template;
        return LISTS[name][at % LISTS[name].length] ?? "";
      });
    return { title: filled(title), body: filled(body) };
  }),
);
