import {BuyerSessionProvider} from "./buyer-session.jsx";
export const metadata = { title: "VelShop | Velnox", description: "ช้อปในแบบของคุณ", manifest: "/manifest.webmanifest", appleWebApp: { capable: true, title: "VelShop" } };
export const viewport = { themeColor: "#0f172a" };
export default function Layout({children}) { return <html lang="th"><body><BuyerSessionProvider>{children}</BuyerSessionProvider></body></html>; }
