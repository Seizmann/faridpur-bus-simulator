export const brand = {
  nameBn: "ফরিদপুর বাস সিমুলেটর",
  nameEn: "FARIDPUR BUS SIMULATOR",
  tagline: "নিজের জেলার রাস্তায়, আসল রুটে বাস চালাও।",
  domain: "faridpurbussimulator.vabobd.top",
  url: "https://faridpurbussimulator.vabobd.top/",
  github: "https://github.com/Seizmann/faridpur-bus-simulator",
  colors: {
    green: "#0B6E4F",
    dark: "#102A24",
    gold: "#F2B705",
    cream: "#FFFBF0",
    paper: "#F7F3EA",
  },
} as const;

export interface RouteStop {
  name: string;
  note?: string;
}

export const routeStops: RouteStop[] = [
  { name: "রাজবাড়ী রাস্তার মোড়" },
  { name: "নতুন বাস স্ট্যান্ড", note: "শুরু" },
  { name: "ভাঙ্গা রাস্তার মোড়" },
  { name: "মেডিকেল" },
  { name: "চরকমলাপুর" },
  { name: "রাজেন্দ্র কলেজ" },
  { name: "টেপাখোলা" },
  { name: "আলিপুর", note: "শেষ" },
];
