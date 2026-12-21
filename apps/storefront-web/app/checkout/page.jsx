import Checkout from "./checkout.jsx";
export const metadata={title:"ตะกร้าและการจัดส่ง | VelShop"};
export default function Page(){
  return <Checkout origin={process.env.NEXT_PUBLIC_VELNOX_COMMERCE_API_ORIGIN??""} catalog={process.env.NEXT_PUBLIC_VELNOX_API_ORIGIN??""} stagingOrders={process.env.NEXT_PUBLIC_VELNOX_STAGING_ORDERS==="1"}/>;
}
