import pandas as pd
from sqlalchemy import create_engine

engine = create_engine(
    "postgresql+psycopg2://superset:superset123@localhost:5432/superstore_data"
)

df = pd.read_csv("data/superstore.csv", encoding="latin1")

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

print("\n✅ Loaded", len(df), "rows into superstore_sales")
