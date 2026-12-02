import { RecentView } from "./RecentView";

export const metadata = { title: "بازدیدهای اخیر", robots: { index: false, follow: true } };

export default function RecentlyViewedPage() {
  return <RecentView />;
}
