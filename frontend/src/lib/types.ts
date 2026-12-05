export type Category = { id: number; name: string; slug: string; description: string | null; icon: string | null; parent_id: number | null; product_count?: number };

export type ProductCard = {
  id: number; slug: string; title: string; short_description: string | null; image_url: string | null; category: Category | null;
  price: string | null; compare_at_price: string | null; discount_percent: number | null; available: boolean;
  stock_state: "in_stock" | "low" | "out_of_stock"; is_featured: boolean; delivery_time: string | null; has_variants: boolean;
  rating?: string | null; review_count?: number; needs_input?: boolean; brand?: { slug: string; name: string } | null;
};

export type Brand = { id: number; slug: string; name: string; name_en: string | null; logo_url: string | null; product_count?: number; description?: string | null };
export type CampaignState = "live" | "upcoming" | "ended" | "inactive";
export type Campaign = {
  id: number; slug: string; title: string; subtitle: string | null; banner_url: string | null; accent: string | null;
  starts_at: string | null; ends_at: string | null; state: CampaignState; coupon_code: string | null;
};
export type PublicCoupon = {
  code: string; type: "percent" | "fixed"; value: string; max_discount: string | null; min_order_amount: string | null;
  ends_at: string | null; description: string | null; scope: string[]; remaining: number | null; personal?: boolean;
};

export type RequiredField = { key: string; label: string; type?: string; required?: boolean; placeholder?: string; pattern?: string };

export type ProductDetail = ProductCard & {
  description: string | null; specs: { label: string; value: string }[]; images: { url: string; alt: string | null }[];
  allow_quantity: boolean; max_per_order: number; required_fields: RequiredField[]; stock: number | null;
  variants: { id: number; title: string; price: string | null; compare_at_price: string | null; available: boolean }[];
};

export type CartItem = {
  id: number; product_id: number; variant_id: number | null; slug: string | null; title: string; image_url: string | null; quantity: number;
  unit_price: string | null; line_total: string; available: boolean; reason: string | null; allow_quantity: boolean; max_per_order: number;
  customer_input: Record<string, string> | null;
};

export type Cart = {
  items: CartItem[]; subtotal: string; discount: string; total: string; coupon_code: string | null; coupon_error: string | null;
  has_unavailable: boolean; loyalty: { points: number; usable_points: number; usable_value: string }; count: number;
};

export type OrderStatus = "pending_payment" | "paid" | "processing" | "submitted_to_provider" | "completed" | "failed" | "cancelled" | "refund_pending" | "refunded";

export type OrderItem = { id: number; title: string; quantity: number; unit_price: string; line_total: string; status: string; delivered_at: string | null; delivery: string | null; customer_input: Record<string, string> | null };

export type Order = {
  number: string; status: OrderStatus; status_label: string; channel: string; subtotal: string; discount_total: string; loyalty_discount: string;
  loyalty_points_used: number; total: string; coupon_code: string | null; payment_method: string | null; created_at: string; paid_at: string | null;
  completed_at: string | null; expires_at: string | null; customer_note: string | null; items?: OrderItem[];
  timeline?: { status: string; label: string; at: string }[];
};

export type User = {
  id: number; phone: string | null; full_name: string | null; email: string | null; is_staff: boolean; totp_enabled: boolean; created_at: string;
  email_verified: boolean; email_verified_at: string | null;
  status: string; roles: string[]; permissions: string[]; identities: { platform: string; username: string | null; phone_verified: boolean }[];
};

export type WalletTx = { id: string; type: string; type_label: string; direction: "credit" | "debit"; amount: string; balance_after: string; description: string | null; reference_type: string | null; reference_id: string | null; created_at: string };

export type Ticket = { number: string; subject: string; category: string; priority: string; status: "open" | "waiting" | "answered" | "closed"; channel: string; rating: number | null; created_at: string; updated_at: string; closed_at: string | null };

export type TicketMessage = { id: number; sender_type: "user" | "staff" | "system"; body: string; is_internal: boolean; attachment: { name: string; mime: string; size: number; id: number } | null; created_at: string };

export type Notification = { id: number; event: string; title: string; body: string; link: string | null; read: boolean; created_at: string };

export type RatingSummary = { average: string | null; count: number; distribution: Record<"1" | "2" | "3" | "4" | "5", number> };

export type Review = { id: number; rating: number; title: string | null; body: string | null; verified: boolean; author: string; created_at: string; reply: string | null; replied_at: string | null; status?: "pending" | "approved" | "rejected" };

export type Question = { id: number; question: string; answer: string | null; author: string; created_at: string; answered_at: string | null; status?: "pending" | "published" | "rejected" };

export type ProductMe = { wishlisted: boolean; stock_alert: boolean; purchased: boolean; review: Review | null; pending_questions: Question[] };

// ---------------------------------------------------------------- blog (Phase 2)
export type BlogCategory = { id: number; slug: string; name: string; description: string | null; post_count?: number };
export type BlogAuthor = { id: number; slug: string; name: string; avatar_url: string | null; bio?: string | null; post_count?: number };
export type BlogCard = {
  id: number; slug: string; title: string; excerpt: string | null; cover_url: string | null; has_video: boolean;
  category: BlogCategory | null; author: BlogAuthor | null; published_at: string | null; reading_minutes: number; views: number;
  is_featured: boolean; tags: string[];
};
export type BlogPost = BlogCard & {
  body: string; video_url: string | null; updated_at: string | null; seo_title: string | null; seo_description: string | null;
  related: BlogCard[]; products: ProductCard[];
};
