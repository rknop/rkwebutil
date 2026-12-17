# This file is part of rkwebutil
#
# rkwebutil is Copyright 2023-2024 by Robert Knop
#
# rkwebutil is free software, available under the BSD 3-clause license (see LICENSE)

import pytest

import psycopg


@pytest.fixture(scope='session')
def dbparams():
    return { 'host': 'postgres',
             'port': 5432,
             'dbname': 'test_rkwebutil',
             'user': 'postgres',
             'password': 'fragile' }


@pytest.fixture(scope='module')
def database( dbparams ):
    try:
        conn = psycopg.connect( **dbparams )
        yield conn
    finally:
        try:
            conn.close()
        except Exception:
            # ¯\(ツ)/¯
            pass
