import Shop from "../shop.jsx";
export default function Page() {
  return <Shop apiOrigin={process.env.NEXT_PUBLIC_VELNOX_API_ORIGIN ?? ""} staging />;
}
