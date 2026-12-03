"""RBAC catalogue. Source of truth for seeding roles/permissions."""

PERMISSIONS: dict[str, str] = {
    "dashboard.view": "مشاهده داشبورد",
    "products.manage": "مدیریت محصولات و دسته‌بندی‌ها",
    "orders.view": "مشاهده سفارش‌ها",
    "orders.manage": "مدیریت و تغییر وضعیت سفارش‌ها",
    "users.view": "مشاهده کاربران",
    "users.manage": "مسدودسازی/رفع مسدودیت کاربران",
    "roles.manage": "مدیریت نقش‌ها و دسترسی‌ها",
    "finance.view": "مشاهده گزارش‌های مالی",
    "finance.manage": "عملیات مالی (بازپرداخت، اصلاح کیف پول، تسویه)",
    "tickets.manage": "پاسخ به تیکت‌ها",
    "coupons.manage": "مدیریت کوپن، گیفت کارت و وفاداری",
    "affiliates.manage": "مدیریت همکاری در فروش",
    "settings.manage": "مدیریت تنظیمات و نرخ ارز",
    "providers.manage": "مدیریت تأمین‌کنندگان",
    "audit.view": "مشاهده لاگ ممیزی",
    "ai.use": "استفاده از دستیار هوش مصنوعی مدیریتی",
    "reviews.manage": "مدیریت نظرات، امتیازها و پرسش‌وپاسخ محصولات",
    "content.manage": "مدیریت وبلاگ و محتوای فروشگاه",
    "notifications.send": "ارسال اعلان همگانی",
}

ROLES: dict[str, tuple[str, list[str]]] = {
    "owner": ("مالک", list(PERMISSIONS)),
    "admin": ("مدیر کل", [p for p in PERMISSIONS if p != "roles.manage"]),
    "orders_manager": ("مدیر سفارش‌ها", ["dashboard.view", "orders.view", "orders.manage", "users.view", "tickets.manage"]),
    "finance_manager": ("مدیر مالی", ["dashboard.view", "finance.view", "finance.manage", "orders.view", "users.view", "affiliates.manage", "coupons.manage"]),
    "support": ("پشتیبان", ["dashboard.view", "tickets.manage", "orders.view", "users.view", "ai.use", "reviews.manage"]),
    "product_operator": ("اپراتور محصولات", ["dashboard.view", "products.manage", "providers.manage", "reviews.manage"]),
}
