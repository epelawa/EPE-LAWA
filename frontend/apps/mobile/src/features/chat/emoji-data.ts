/**
 * The emoji shown in the reaction "+" picker and the composer's emoji panel.
 * Plain Unicode (the phone's own emoji font draws them); grouped like the
 * keyboards people already know.
 */
export const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"] as const;

export type EmojiGroup = { key: string; label: string; icon: string; emoji: string[] };

const list = (value: string) => value.trim().split(/\s+/);

export const EMOJI_GROUPS: EmojiGroup[] = [
  {
    key: "smileys", label: "Smileys", icon: "😀",
    emoji: list(`😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😗 😚 😙 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 😮‍💨 🤥 😌 😔 😪 🤤 😴 😷 🤒 🤕 🤢 🤮 🥵 🥶 🥴 😵 🤯 🤠 🥳 😎 🤓 🧐 😕 😟 🙁 😮 😯 😲 😳 🥺 🥹 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬 😈 👿 💀 💩 🤡 👻 👽 🤖`),
  },
  {
    key: "people", label: "People", icon: "👍",
    emoji: list(`👋 🤚 🖐️ ✋ 🖖 👌 🤌 🤏 ✌️ 🤞 🫰 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 🫶 👐 🤲 🤝 🙏 ✍️ 💅 💪 🦾 🧠 👀 👁️ 👅 👄 👶 🧒 👦 👧 🧑 👨 👩 🧓 👴 👵 🙍 🙎 🙅 🙆 💁 🙋 🙇 🤦 🤷 👮 👷 💂 🕵️ 👩‍⚕️ 👨‍🌾 👩‍🍳 👨‍🎓 👩‍🏫 👨‍💻 👩‍💼 👨‍🔧 👩‍🔬 👨‍🎤 🤵 👰 🤰 🧕 👳 🧔 💃 🕺 👯 🧘 🏃 🚶 👪`),
  },
  {
    key: "hearts", label: "Hearts", icon: "❤️",
    emoji: list(`❤️ 🧡 💛 💚 💙 💜 🤎 🖤 🤍 💔 ❤️‍🔥 ❤️‍🩹 ❣️ 💕 💞 💓 💗 💖 💘 💝 💟 💌 💋 💯 💢 💥 💫 💦 💨 🕳️ 💬 🗨️ 💭 💤`),
  },
  {
    key: "nature", label: "Animals & nature", icon: "🐶",
    emoji: list(`🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🙈 🙉 🙊 🐔 🐧 🐦 🐤 🦆 🦅 🦉 🐺 🐗 🐴 🦄 🐝 🐛 🦋 🐌 🐞 🐜 🦟 🐢 🐍 🦎 🐙 🦑 🦐 🦀 🐡 🐠 🐟 🐬 🐳 🐋 🦈 🐊 🐅 🐆 🦓 🦍 🐘 🦛 🦏 🐪 🦒 🐃 🐂 🐄 🐎 🐖 🐏 🐑 🐐 🦌 🐕 🐈 🐓 🦃 🦚 🦜 🕊️ 🐇 🌵 🎄 🌲 🌳 🌴 🌱 🌿 ☘️ 🍀 🍃 🍂 🍁 🌾 🌺 🌻 🌹 🥀 🌷 🌼 🌸 💐 🍄 🌎 🌍 🌙 ⭐ 🌟 ✨ ⚡ 🔥 🌈 ☀️ 🌤️ ⛅ 🌧️ ⛈️ ❄️ ☃️ 🌊 💧`),
  },
  {
    key: "food", label: "Food & drink", icon: "🍔",
    emoji: list(`🍏 🍎 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🫐 🍈 🍒 🍑 🥭 🍍 🥥 🥝 🍅 🍆 🥑 🥦 🥬 🥒 🌶️ 🌽 🥕 🧄 🧅 🥔 🍠 🥐 🍞 🥖 🧀 🥚 🍳 🥞 🥓 🥩 🍗 🍖 🌭 🍔 🍟 🍕 🥪 🌮 🌯 🥗 🍝 🍜 🍲 🍛 🍣 🍱 🥟 🍤 🍚 🍙 🍘 🥮 🍢 🍧 🍨 🍦 🥧 🧁 🍰 🎂 🍮 🍭 🍬 🍫 🍿 🍩 🍪 🥜 🍯 🥛 ☕ 🍵 🧃 🥤 🧋 🍶 🍺 🍻 🥂 🍷 🥃 🍸 🍹 🧉 🍾 🧊`),
  },
  {
    key: "activity", label: "Activities", icon: "⚽",
    emoji: list(`⚽ 🏀 🏈 ⚾ 🎾 🏐 🏉 🎱 🏓 🏸 🥅 🏒 🏏 ⛳ 🏹 🎣 🥊 🥋 🎽 ⛸️ 🛹 🏋️ 🤸 ⛹️ 🤺 🏊 🚴 🏆 🥇 🥈 🥉 🏅 🎖️ 🎗️ 🎫 🎟️ 🎪 🎭 🎨 🎬 🎤 🎧 🎼 🎹 🥁 🎷 🎺 🎸 🪕 🎻 🎲 ♟️ 🎯 🎳 🎮 🧩 🎉 🎊 🎈 🎁 🎀 🪅 🎆 🎇`),
  },
  {
    key: "travel", label: "Travel & places", icon: "🚗",
    emoji: list(`🚗 🚕 🚙 🚌 🚎 🏎️ 🚓 🚑 🚒 🚐 🛻 🚚 🚛 🚜 🛵 🏍️ 🛺 🚲 🛴 🚨 🚔 🚍 🚘 🚖 ✈️ 🛫 🛬 🚁 🚀 🛸 🚢 ⛴️ 🛥️ 🚤 ⛵ 🛶 ⚓ ⛽ 🚧 🚦 🗺️ 🏠 🏡 🏘️ 🏢 🏬 🏣 🏥 🏦 🏨 🏪 🏫 🏛️ ⛪ 🕌 🕍 🏟️ 🏖️ 🏝️ 🏜️ 🌋 ⛰️ 🏕️ 🌅 🌄 🌇 🌆 🌃 🌉 🎡 🎢`),
  },
  {
    key: "objects", label: "Objects", icon: "💡",
    emoji: list(`⌚ 📱 💻 ⌨️ 🖥️ 🖨️ 🖱️ 💽 💾 📷 📸 📹 🎥 📞 ☎️ 📺 📻 🎙️ ⏰ ⏳ 🔋 🔌 💡 🔦 🕯️ 💸 💵 💰 💳 💎 ⚖️ 🔧 🔨 🛠️ ⚙️ 🧱 🔫 💣 🔪 🛡️ 🔮 💊 💉 🩺 🧬 🦠 🧹 🧺 🧻 🚽 🛁 🔑 🗝️ 🚪 🛋️ 🛏️ 🧸 🖼️ 🛍️ 🛒 🎁 ✉️ 📩 📦 📜 📄 📅 📆 🗓️ 📇 📈 📉 📊 📋 📌 📍 📎 🖊️ ✏️ 📝 📁 📰 📚 📖 🔖 🔗 🔒 🔓`),
  },
  {
    key: "symbols", label: "Symbols", icon: "✅",
    emoji: list(`✅ ☑️ ✔️ ❌ ❎ ➕ ➖ ➗ ✖️ ♾️ ‼️ ⁉️ ❓ ❔ ❕ ❗ 〰️ ⚠️ 🚸 ⛔ 🚫 📵 🔞 ☢️ ☣️ ⬆️ ↗️ ➡️ ↘️ ⬇️ ↙️ ⬅️ ↖️ ↕️ ↔️ 🔄 🔙 🔚 🔛 🔜 🔝 🛐 ⚛️ ☮️ ☯️ ☪️ ✝️ 🕉️ ♈ ♉ ♊ ♋ ♌ ♍ ♎ ♏ ♐ ♑ ♒ ♓ 🆗 🆕 🆙 🆒 🆓 🆘 🔴 🟠 🟡 🟢 🔵 🟣 ⚫ ⚪ 🟤 🔺 🔻 🔸 🔹 🔶 🔷 💠 🔘 🎵 🎶 💲 ©️ ®️ ™️`),
  },
  {
    key: "flags", label: "Flags", icon: "🇳🇬",
    emoji: list(`🇳🇬 🏁 🚩 🎌 🏴 🏳️ 🏳️‍🌈 🇬🇭 🇰🇪 🇿🇦 🇧🇯 🇨🇲 🇸🇳 🇨🇮 🇪🇬 🇲🇦 🇪🇹 🇺🇬 🇹🇿 🇷🇼 🇬🇧 🇺🇸 🇨🇦 🇫🇷 🇩🇪 🇮🇹 🇪🇸 🇵🇹 🇳🇱 🇧🇪 🇮🇪 🇧🇷 🇦🇷 🇯🇲 🇨🇳 🇯🇵 🇰🇷 🇮🇳 🇦🇪 🇸🇦 🇹🇷 🇦🇺`),
  },
];

/**
 * Type ":" and a word (":laugh", ":fire") to get matching emoji above the
 * keyboard, like Telegram and Slack. A small hand-picked word list, kept on
 * the phone.
 */
const SHORTCUTS: Array<[string, string]> = [
  ["smile", "😀 😄 😊 🙂"], ["happy", "😀 😁 😊 🥳"], ["laugh", "😂 🤣 😆 😅"], ["lol", "😂 🤣"], ["joy", "😂 🥹"],
  ["wink", "😉 😜"], ["love", "❤️ 😍 🥰 😘 💕"], ["heart", "❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💔"], ["kiss", "😘 😗 💋"],
  ["cool", "😎 🆒"], ["think", "🤔 🧐"], ["sad", "😢 😭 😞 🥺"], ["cry", "😭 😢 🥹"], ["angry", "😠 😡 🤬"], ["mad", "😡 🤬"],
  ["shock", "😱 😮 😲 🤯"], ["wow", "😮 🤩 😲"], ["sleep", "😴 💤 🥱"], ["tired", "😩 😫 🥱"], ["sick", "🤒 🤢 😷"],
  ["shy", "🙈 😳 🤭"], ["eyes", "👀"], ["skull", "💀"], ["dead", "💀 😵"], ["clown", "🤡"], ["poop", "💩"],
  ["ok", "👌 🆗"], ["yes", "👍 ✅"], ["no", "👎 ❌ 🙅"], ["like", "👍"], ["thumbs", "👍 👎"], ["clap", "👏"],
  ["pray", "🙏"], ["thanks", "🙏 🤝"], ["please", "🙏 🥺"], ["wave", "👋"], ["hi", "👋 🙋"], ["bye", "👋"],
  ["hug", "🤗 🫂"], ["muscle", "💪"], ["strong", "💪 🦾"], ["fingers", "🤞 ✌️"], ["point", "👉 👈 👆 👇"], ["hands", "🙌 👐 🤲"],
  ["party", "🥳 🎉 🎊"], ["celebrate", "🎉 🥳 🍾 🎊"], ["congrats", "🎉 👏 🥂"], ["birthday", "🎂 🥳 🎁 🎈"], ["gift", "🎁"],
  ["fire", "🔥"], ["lit", "🔥"], ["star", "⭐ 🌟 ✨"], ["sparkle", "✨"], ["100", "💯"], ["check", "✅ ✔️"], ["cross", "❌"],
  ["warning", "⚠️"], ["money", "💰 💵 🤑"], ["cash", "💵 💰"], ["sun", "☀️ 🌤️"], ["rain", "🌧️ ☔"], ["moon", "🌙"],
  ["flower", "🌸 🌺 🌻 🌹"], ["rose", "🌹"], ["tree", "🌳 🌴"], ["water", "💧 🌊"], ["sea", "🌊 🐟"], ["fish", "🐟 🐠 🎣"],
  ["dog", "🐶 🐕"], ["cat", "🐱 🐈"], ["chicken", "🐔 🍗"], ["food", "🍲 🍛 🍚 🍗"], ["rice", "🍚 🍛"], ["eat", "😋 🍽️"],
  ["drink", "🥤 🍹 🍺"], ["coffee", "☕"], ["tea", "🍵"], ["beer", "🍺 🍻"], ["cake", "🎂 🍰"], ["football", "⚽"],
  ["ball", "⚽ 🏀"], ["win", "🏆 🥇"], ["music", "🎵 🎶 🎧"], ["radio", "📻"], ["phone", "📱 📞"], ["car", "🚗 🚕"],
  ["bus", "🚌"], ["home", "🏠 🏡"], ["church", "⛪"], ["mosque", "🕌"], ["school", "🏫 🎓"], ["book", "📖 📚"],
  ["news", "📰"], ["time", "⏰ ⌛"], ["camera", "📷"], ["nigeria", "🇳🇬"], ["flag", "🇳🇬 🏳️"], ["rocket", "🚀"],
];

export function emojiShortcuts(query: string, limit = 8): string[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const exact = SHORTCUTS.filter(([word]) => word === q);
  const starts = SHORTCUTS.filter(([word]) => word !== q && word.startsWith(q));
  const out: string[] = [];
  for (const [, emoji] of [...exact, ...starts]) for (const e of emoji.split(" ")) if (!out.includes(e)) out.push(e);
  return out.slice(0, limit);
}
