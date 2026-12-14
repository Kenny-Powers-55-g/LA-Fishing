"""Shared by every Python test: no test may reach the internet. tests/fakes.py answers every data source; if code
ever goes around the fakes (say a module that took its own copy of get_json before fakes.install() swapped it),
the connection fails at once here instead of quietly fetching live data."""
import socket

_real_connect = socket.socket.connect


def _no_network(self, address, *a, **k):
    if self.family == getattr(socket, "AF_UNIX", None):
        return _real_connect(self, address, *a, **k)
    raise OSError(f"tests must not use the network (tried {address!r})")


socket.socket.connect = _no_network
socket.create_connection = lambda address, *a, **k: (_ for _ in ()).throw(OSError(f"tests must not use the network (tried {address!r})"))
