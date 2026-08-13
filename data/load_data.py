import os
from pathlib import Path

import pandas as pd
import psycopg2
from sqlalchemy import create_engine

PGHOST = os.environ.get("PGHOST", "localhost")
PGPORT = os.environ.get("PGPORT", "5432")
PGUSER = os.environ.get("PGUSER", "superset")
PGPASSWORD = os.environ.get("PGPASSWORD", "superset123")
PGDATABASE = os.environ.get("PGDATABASE", "superstore_data")

CSV_PATH = Path(__file__).resolve().parent / "superstore.csv"


def ensure_database_exists():
    """CREATE DATABASE can't run inside a transaction, and Postgres has no
    'CREATE DATABASE IF NOT EXISTS' -- check pg_database first."""
    conn = psycopg2.connect(
        host=PGHOST, port=PGPORT, user=PGUSER, password=PGPASSWORD, dbname="postgres"
    )
    conn.autocommit = True
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT 1 FROM pg_database WHERE datname = %s", (PGDATABASE,))
            if cur.fetchone() is None:
                cur.execute(f'CREATE DATABASE "{PGDATABASE}"')
                print(f"Created database '{PGDATABASE}'")
            else:
                print(f"Database '{PGDATABASE}' already exists")
    finally:
        conn.close()


ensure_database_exists()

engine = create_engine(
    f"postgresql+psycopg2://{PGUSER}:{PGPASSWORD}@{PGHOST}:{PGPORT}/{PGDATABASE}"
)

df = pd.read_csv(CSV_PATH, encoding="latin1")

df.columns = (
    df.columns
    .str.strip()
    .str.lower()
    .str.replace(" ", "_")
    .str.replace("-", "_")
)

df["order_date"] = pd.to_datetime(df["order_date"], dayfirst=False)
df["ship_date"]  = pd.to_datetime(df["ship_date"],  dayfirst=False)

df["order_year"]  = df["order_date"].dt.year
df["order_month"] = df["order_date"].dt.month
df["order_day"]   = df["order_date"].dt.day
df["order_dow"]   = df["order_date"].dt.dayofweek

print("Shape:", df.shape)
print("Columns:", df.columns.tolist())
print("Date range:", df["order_date"].min(), "→", df["order_date"].max())

df.to_sql(
    "superstore_sales",
    engine,
    if_exists="replace",
    index=False,
    chunksize=500
)

print(f"\nLoaded {len(df)} rows into {PGDATABASE}.superstore_sales")
