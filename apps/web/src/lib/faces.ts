import { agentInput } from "@company/shared";

/** Each with its name, and after the comma more words that find it. */
const named = `
🦊 fox, animal clever|🐻 bear, animal|🐼 panda, animal|🐨 koala, animal|🦁 lion, animal
🐯 tiger, animal|🐸 frog, animal|🐵 monkey, animal|🐰 rabbit, animal bunny|🐶 dog, animal
🐱 cat, animal|🐭 mouse, animal|🐹 hamster, animal|🐮 cow, animal|🐷 pig, animal
🐔 chicken, animal hen|🦉 owl, bird animal wise night|🦅 eagle, bird animal|🦜 parrot, bird animal
🐧 penguin, bird animal|🦆 duck, bird animal|🐢 turtle, animal slow|🐙 octopus, animal sea
🐬 dolphin, animal sea|🐳 whale, animal sea|🦈 shark, animal sea|🦀 crab, animal sea
🐝 bee, insect animal busy|🦋 butterfly, insect animal|🐞 ladybug, beetle insect animal
🐜 ant, insect animal busy|🦄 unicorn, animal magic|🤖 robot, machine|👾 alien, game monster
👻 ghost|🎃 pumpkin, halloween|🧙 wizard, magic|🥷 ninja|🦸 superhero|🧑‍🚀 astronaut, space
🧑‍💼 office worker, business|🧑‍💻 developer, computer code|🧑‍🔬 scientist, research lab
🧑‍⚖️ judge, law legal|🧑‍🏫 teacher, school training|🧑‍🍳 cook, chef food|🧑‍🎨 artist, design
🧑‍🔧 mechanic, repair support|🕵️ detective, search research|💂 guard, security
👷 builder, construction|🧑‍🌾 farmer, garden|🧑‍⚕️ doctor, health|🧑‍🚒 firefighter, emergency
🧑‍✈️ pilot, travel|🧑‍🎤 singer, music|🧮 abacus, finance payroll numbers|💰 money, finance budget
💶 euro, money finance|💳 card, payment finance|🧾 receipt, invoice finance|🏦 bank, finance
📈 chart, growth sales finance|📊 bars, report numbers|📋 clipboard, list tasks
📝 memo, notes writing|📚 books, library knowledge|📖 book, reading|🗂️ folders, files archive
📦 package, shipping orders|📮 postbox, mail|✉️ envelope, mail email|📣 megaphone, marketing news
📰 newspaper, news press|💬 speech, chat support|☎️ telephone, call support
📅 calendar, dates planning|⏰ clock, alarm time reminder|📌 pin|📎 paperclip, files
🔍 magnifier, search research|💡 lightbulb, idea|🧠 brain, thinking|🧪 test tube, experiment lab
🔬 microscope, research science|🔭 telescope, space research|🧭 compass, direction strategy
🗺️ map, travel|⚖️ scales, law legal contracts|🔒 lock, security|🔑 key, access
🛡️ shield, security|🩺 stethoscope, health|🧰 toolbox, repair support|🔧 wrench, repair
⚙️ gear, settings engineering|💻 laptop, computer code|🖥️ desktop, computer|📱 phone, mobile
🐛 bug, code testing|🧩 puzzle|🎯 target, goals sales|🏆 trophy, winner|🥇 medal, first
🎨 palette, design art|✏️ pencil, writing design|📷 camera, photo|🎬 film, video
🎧 headphones, music support|🎤 microphone, podcast|🎸 guitar, music|🎲 dice, game
🚀 rocket, launch space|✈️ plane, travel|🚗 car, travel|🚲 bicycle, travel|🚢 ship, shipping
🏠 house, home property|🏢 office building, company|🏭 factory, production|🌍 earth, world globe
🌱 seedling, plant growth|🌳 tree, plant nature|🌵 cactus, plant|🌻 sunflower, flower plant
🍀 clover, luck plant|🌈 rainbow|☀️ sun, weather|🌙 moon, night|⭐ star, favorite
⚡ lightning, fast energy|🔥 fire, hot|❄️ snowflake, cold winter|🌊 wave, sea|🍎 apple, fruit food
🍋 lemon, fruit food|🥑 avocado, fruit food|🌶️ chili pepper, hot food|🍄 mushroom, food
🥐 croissant, breakfast food|🍕 pizza, food|🍪 cookie, food|☕ coffee, drink break|🍵 tea, drink
❤️ heart, love people|🎁 gift, present|🎉 party, celebration events
👋 wave, hello welcome onboarding|🤝 handshake, sales partners deals|🙌 hands, celebration
👀 eyes, watch review|💎 diamond, gem quality`;

export const faces = named
  .trim()
  .split(/[\n|]/u)
  .map((entry) => {
    const [face = ""] = entry.split(" ", 1);
    const words = entry.slice(face.length + 1);
    return { face, words, name: words.split(",", 1)[0] ?? "" };
  });

/** Faces that every word of the search fits, or the emoji that someone typed there. */
export function findFaces(search: string): Array<string> {
  const typed = agentInput.shape.face.safeParse(search.trim());
  if (typed.success) {
    return [typed.data];
  }
  const parts = search.trim().toLowerCase().split(/\s+/u);
  return faces
    .filter(({ words }) => parts.every((part) => words.includes(part)))
    .map(({ face }) => face);
}

export const faceName = (face: string) => faces.find((it) => it.face === face)?.name ?? face;

/** Something to start with, so that nobody has to choose one. */
export const someFace = () => faces[Math.floor(Math.random() * faces.length)]?.face ?? "🤖";
