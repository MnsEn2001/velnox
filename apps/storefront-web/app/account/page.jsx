import BuyerAccount from "./buyer-account.jsx";
export const metadata={title:"บัญชีผู้ซื้อ | VelShop",robots:{index:false,follow:false}};
export default function Page() {
  return <BuyerAccount origin={process.env.NEXT_PUBLIC_VELNOX_COMMERCE_API_ORIGIN??""}
    catalog={process.env.NEXT_PUBLIC_VELNOX_API_ORIGIN??""} enabled={process.env.NEXT_PUBLIC_VELNOX_BUYER_ACCOUNT==="1"}
    privatePhotosEnabled={process.env.NEXT_PUBLIC_VELNOX_BUYER_PRIVATE_PHOTOS==="1"}/>;
}
