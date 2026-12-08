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
