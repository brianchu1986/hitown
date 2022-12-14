from dataclasses import dataclass, field
import datetime as dt


@dataclass
class User:
    _id: str
    email: str
    password: str
    cipher: dict
    confirmation: tuple
    confirmed: bool
    temp_password: tuple
    last_backtest: dt.datetime
    energon: int
    energon_shards: int
    history: list[dict] = field(default_factory=list)
    watchlist: list = field(default_factory=list)
    active_subscription: list = field(default_factory=list)
    model_subscription: list = field(default_factory=list)


@dataclass
class UserHistory:
    _id: str
    event: str
    datetime: dt.datetime
    details: dict


@dataclass
class MenuItems:
    _id: str
    code: str
    name: str
    chn_name: str
    description: str
    price: str
    member_price: str
    category: str
