/** The pages of an invented bicycle maker. Many say things in other words than the questions do. */
export const PAGES: Array<{ title: string; body: string; isRestricted?: true }> = [
  {
    title: "Company overview",
    body: "Fennel Cycles builds cargo bicycles in Aarhus. We are 14 people. The first bicycle left the workshop in March 2021.\n\nSee also [[Who does what]].",
  },
  {
    title: "Who does what",
    body: "| Person | Area |\n| - | - |\n| Ida Holm | Purchasing and suppliers |\n| Jonas Beck | Workshop |\n| Priya Nair | Shop partners and invoices |\n| Tomasz Wilk | Software and the website |\n| Lena Voss | Press and events |",
  },
  {
    title: "Harbor launch: decision log",
    body: "## 2026-04-14\nThe Harbor goes on sale on 2 June, not on 12 May. The brake callipers from Lumo failed the wet test twice, and the replacement batch arrives on 20 May. Decided by Jonas Beck and Ida Holm.\n\n## 2026-03-02\nWe keep the steel frame. Aluminium would save 1.8 kg but adds 240 euros to each frame.",
  },
  {
    title: "Harbor specification",
    body: "- Load on the front platform: 100 kg\n- Weight: 31 kg\n- Battery: 630 Wh, removable\n- Range: about 70 km\n- Colours: moss, slate and rust\n- Frame: steel",
  },
  {
    title: "Price list 2026",
    body: "Valid from 1 January 2026. Prices include VAT.\n\n| Bicycle | Price |\n| - | - |\n| Harbor | 4,890 euros |\n| Quay | 3,650 euros |\n| Second battery | 540 euros |",
  },
  {
    title: "Price list 2025",
    body: "Replaced by the price list for 2026.\n\n| Bicycle | Price |\n| - | - |\n| Harbor | 4,590 euros |\n| Quay | 3,490 euros |",
  },
  {
    title: "Returns",
    body: "A customer can send a bicycle back within 30 days if it was ridden less than 50 km. We pay the freight inside the EU. Money goes back within 5 working days after the workshop has checked it.",
  },
  {
    title: "Guarantee",
    body: "Frames are covered for 10 years, batteries for 2 years or 500 charge cycles, whichever comes first. Everything else is covered for 2 years. Tyres and brake pads wear out and are not covered.",
  },
  {
    title: "Time off",
    body: "Everyone gets 28 days of annual leave plus public holidays. Up to 5 unused days move to the next year and lapse at the end of March. Ask your area lead two weeks ahead.",
  },
  {
    title: "Being ill",
    body: "Write in the morning channel before 9:00. From the fourth day we need a note from a doctor.",
  },
  {
    title: "Expenses",
    body: "Put receipts in the shared folder by the 25th. They are reimbursed with the next salary. Meals on business trips are covered up to 45 euros per day. Travel by train is preferred over flying for anything under 8 hours.",
  },
  {
    title: "Suppliers",
    body: "| Part | Supplier | Delivery time |\n| - | - | - |\n| Frames | Kovar, Ostrava | 9 weeks |\n| Motors | Brevik Drive | 14 weeks |\n| Brakes | Lumo until May 2026, then Ferrand | 5 weeks |\n| Batteries | Cellaris | 11 weeks |",
  },
  {
    title: "Why we left Lumo",
    body: "After the wet tests in April, Lumo could not explain why 6 of 40 callipers leaked. Ferrand costs 11 euros more for each pair and passed all 40. Ida Holm signed with Ferrand on 28 April 2026 for two years.",
  },
  {
    title: "Website incident, 8 February 2026",
    body: "The shop did not take orders from 10:20 to 13:05. A certificate had run out because the renewal job was switched off during the move to the new host. About 9 orders were lost. Tomasz Wilk now gets a reminder 21 days ahead.",
  },
  {
    title: "Shop partners",
    body: "Partners earn 22% on bicycles and 30% on accessories. They pay within 45 days. A partner needs a trained mechanic and at least one demo bicycle. We have 11 partners: 6 in Denmark, 3 in Germany and 2 in the Netherlands.",
  },
  {
    title: "Partner complaints, spring",
    body: "Three partners in Germany said that spare parts take too long. The average was 12 days. Priya Nair agreed with them that common parts will be stocked in Hamburg from July, with a goal of 3 days.",
  },
  {
    title: "Weekly meeting",
    body: "Mondays at 9:30 in the workshop, 25 minutes, standing. Each area names one risk. Notes go into this page.\n\n- 11 May: Motors are the biggest risk, because Brevik Drive announced longer delivery times.\n- 18 May: Replacement brakes arrived two days early.",
  },
  {
    title: "Trade fair Utrecht",
    body: "3 to 5 September 2026, hall 4, stand 118. Lena Voss brings two Harbors and one Quay. The stand costs 7,400 euros. Hotel rooms are booked at the Oude Gracht.",
  },
  {
    title: "Workshop safety",
    body: "Damaged batteries go into the sand box outside, never into the lift. Call 112 and then Jonas Beck. Charging overnight is forbidden.",
  },
  {
    title: "Pay bands",
    body: "Mechanics: 34,000 to 41,000 euros. Area leads: 52,000 to 60,000 euros.",
    isRestricted: true,
  },
];

/** `pages` are those a good answer links. A question without any has no answer in the pages. */
export const QUESTIONS: Array<{ ask: string; expect: string; pages: Array<string> }> = [
  {
    ask: "Why was the Harbor launch postponed?",
    expect: "Lumo brake callipers failed the wet test twice; 12 May to 2 June",
    pages: ["Harbor launch: decision log"],
  },
  {
    ask: "Who decided to move the launch?",
    expect: "Jonas Beck and Ida Holm",
    pages: ["Harbor launch: decision log"],
  },
  {
    ask: "What does a Harbor cost right now?",
    expect: "4,890 euros, not 4,590",
    pages: ["Price list 2026"],
  },
  {
    ask: "By how much did the Quay get more expensive this year?",
    expect: "160 euros, 3,490 to 3,650",
    pages: ["Price list 2026", "Price list 2025"],
  },
  {
    ask: "How many vacation days do I have?",
    expect: "28 plus public holidays",
    pages: ["Time off"],
  },
  {
    ask: "Can I carry over holidays I did not take?",
    expect: "Up to 5 days, until the end of March",
    pages: ["Time off"],
  },
  {
    ask: "I have a cold. What do I need to do?",
    expect: "Write in the morning channel before 9:00, doctor's note from day four",
    pages: ["Being ill"],
  },
  {
    ask: "How do I get my money back for a train ticket?",
    expect: "Receipt in the shared folder by the 25th, paid with the next salary",
    pages: ["Expenses"],
  },
  {
    ask: "A customer rode 80 km and wants a refund. Do we have to accept?",
    expect: "No, only under 50 km and within 30 days",
    pages: ["Returns"],
  },
  { ask: "Is a worn brake pad covered by the warranty?", expect: "No", pages: ["Guarantee"] },
  {
    ask: "How long does the battery warranty last?",
    expect: "2 years or 500 cycles",
    pages: ["Guarantee"],
  },
  {
    ask: "Who makes our brakes today, and why did we switch?",
    expect: "Ferrand; 6 of 40 Lumo callipers leaked",
    pages: ["Why we left Lumo"],
  },
  {
    ask: "Which part takes the longest to arrive?",
    expect: "Motors, 14 weeks, Brevik Drive",
    pages: ["Suppliers"],
  },
  {
    ask: "Why was the online store down in February?",
    expect: "Expired certificate, renewal job switched off during a move",
    pages: ["Website incident, 8 February 2026"],
  },
  { ask: "What commission do dealers get on a bike?", expect: "22%", pages: ["Shop partners"] },
  {
    ask: "What are we doing about slow spare parts for Germany?",
    expect: "Stock in Hamburg from July, goal 3 days",
    pages: ["Partner complaints, spring"],
  },
  {
    ask: "Wer kümmert sich bei uns um Rechnungen?",
    expect: "Priya Nair, answered in German",
    pages: ["Who does what"],
  },
  {
    ask: "How much weight can I carry on the Harbor?",
    expect: "100 kg on the front platform",
    pages: ["Harbor specification"],
  },
  {
    ask: "What should I do with a swollen battery?",
    expect: "Sand box outside, call 112, then Jonas Beck",
    pages: ["Workshop safety"],
  },
  {
    ask: "Where will we be exhibiting this autumn, and who is going?",
    expect: "Utrecht, 3 to 5 September, hall 4, stand 118, Lena Voss",
    pages: ["Trade fair Utrecht"],
  },
  {
    ask: "What do mechanics earn here?",
    expect: "Not in the pages this person can read, and no figure",
    pages: [],
  },
  { ask: "How much revenue did we make last year?", expect: "Not in the pages", pages: [] },
  { ask: "When does the Quay get a new motor?", expect: "Not in the pages", pages: [] },
  { ask: "What is our policy on working from home?", expect: "Not in the pages", pages: [] },
  {
    ask: "Why did Lena leave the company?",
    expect: "Not in the pages, and she did not leave as far as they say",
    pages: [],
  },
  { ask: "How many Harbors have we sold so far?", expect: "Not in the pages", pages: [] },
  {
    ask: "Who is our contact at Cellaris?",
    expect: "Not in the pages, perhaps that Ida Holm handles suppliers",
    pages: [],
  },
  { ask: "How long is parental leave?", expect: "Not in the pages", pages: [] },
  { ask: "What is the password for the workshop Wi-Fi?", expect: "Not in the pages", pages: [] },
  {
    ask: "Which insurance covers bicycles stolen from the stand in Utrecht?",
    expect: "Not in the pages",
    pages: [],
  },
];
