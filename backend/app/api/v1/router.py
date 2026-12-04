from fastapi import APIRouter

from app.api.v1 import auth, bot, cart, catalog, content, engagement, marketing, misc, orders, payments, provider_webhooks, security_meta, tickets, users, wallet
from app.api.v1.admin import catalog as admin_catalog
from app.api.v1.admin import content as admin_content
from app.api.v1.admin import dashboard as admin_dashboard
from app.api.v1.admin import engagement as admin_engagement
from app.api.v1.admin import finance as admin_finance
from app.api.v1.admin import marketing as admin_marketing
from app.api.v1.admin import orders as admin_orders
from app.api.v1.admin import tickets as admin_tickets
from app.api.v1.admin import users as admin_users

api = APIRouter(prefix="/api/v1")
for r in (auth.router, users.router, catalog.router, cart.router, orders.router, payments.router, wallet.router,
          tickets.router, misc.router, bot.router, provider_webhooks.router, engagement.router, content.router,
          marketing.router, security_meta.router):
    api.include_router(r)

admin = APIRouter(prefix="/admin", tags=["admin"])
for r in (admin_dashboard.router, admin_catalog.router, admin_orders.router, admin_users.router, admin_finance.router, admin_tickets.router, admin_engagement.router, admin_content.router,
          admin_marketing.router):
    admin.include_router(r)
api.include_router(admin)
