import collections.abc
import functools
import hashlib
import io
import logging
import os
import pathlib
import re
import subprocess
import textwrap
import time
import unicodedata
import uuid

import numpy as np

import psycopg
import psycopg.types
from psycopg import sql

from rkwebutil.rklogger import rkLogger
from rkwebutil.rkwebutil import retry_with_sleep, isseq, cached_classproperty


# ======================================================================
# Originally written for SeeChange https://github.com/c3-time-domain/SeeChange
#   under the LBNL BSD variant license

class PGDBTimings:
    def __init__( self ):
        self.reset()

    def reset( self ):
        self.last_query_time = None
        self.last_commit_time = None
        self.last_fetch_time = None
        self.tot_query_time = 0.
        self.tot_commit_time = 0.
        self.tot_fetch_time = 0.


class PGDB:
    """A class that encapsulates a psycopg connection to a PostgreSQL database.

    Use this in a context manager:

       with PGDB() as dbcon:
           rows, cols = dbcon.execute( query, subdict )
           # do other things

    If you access this outside a context manager (i.e. just making the
    object directly), make SURE to call its close() method when you are
    done with it.

    It will automatically close the connection when the with block ends.
    You can pass either a psycopg.connection or a PGDB object to the
    PGDB constructor, and it will reuse that connection; in that case,
    it *won't* close the connection, trusting wherever the connection
    came from to close it.  Do this if you call functions within a block
    where you already have an open connection; pass the PGDB object to
    the function, have the function use that in the constructor.

    Send queries using dbcon.execute() and dbcon.execute_nofetch()

    If for some reason you need access to the underlying cursor, you can
    get it from the cursor property of the PGDB object.

    """

    _sleept = 0.25
    _sleepmin = 0.125
    _sleepfac = 2
    _sleepfuzz = 0.1
    _sleepmax = 4.0

    _echoqueries = False
    _alwaysexplain = False
    _alwaysanalyze = False

    _params = { 'host': None,
                'port': None,
                'dbname': None,
                'user': None,
                'password': None,
                'client_encoding': 'UTF8' }

    @staticmethod
    def set_connection_info( host=None, port=5432, dbname=None, user=None,
                             password=None, password_file=None, client_encoding='UTF8' ):
        if any( x is None for x in (host, port, dbname, user, client_encoding) ):
            raise ValueError( "Must specify all of host, dbname, user; port and client_encoding can't be None" )

        PGDB._params['host'] = host
        PGDB._params['port'] = port
        PGDB._params['dbname'] = dbname
        PGDB._params['user'] = user
        PGDB._params['client_encoding'] = client_encoding
        if password is not None:
            PGDB._params['password'] = password
        elif password_file is not None:
            with open( password_file ) as ifp:
                PGDB._params['password'] = ifp.readline().strip()
        else:
            raise ValueError( "Must give either password or password_file" )


    def __init__( self, con=None, dictcursor=False,
                  sleept=None, sleepmin=None, sleepfac=None, sleepfuzz=None, sleepmax=None,
                  echoqueries=None, alwaysexplain=None, alwaysanalyze=None,
                  host=None, port=5432, dbname=None, user=None, password=None, password_file=None,
                  client_encoding='UTF8', set_default_connection_info=True
                 ):
        """Instantiate.

        If you use this, either use it in a with block that doesn't last
        too long, or call close(), and soon.

        It will use the connection it is passed, or, if not, make a new
        connection and hold on to it.  It will relinquish the connection
        when you call the object's close method.  (This may or may not
        actually close the connection to the database, based on how the
        class was instantiated.)  Better, use this inside a context
        manager; then the connection is relinquished when the connection
        is released.  Example:

           with PGDB( oldconnection ) as pgdb:
               # do things

        Where oldconnection can be, ideally, a PGDB, but can also be a
        psycopg.Connection or a psycopg.Cursor.  The passed connection
        will be wrapped by this PGDB, and will *not* be closed when the
        with block (as whoever opened it and started this with block
        will still be expecting it to be there).  If oldconnection is
        None, then a new connection is made, and closed when the with
        block ends.

        In the event that you're opening a new connection, it will retry
        the connection if it fails with a psycopg.OperationalError.
        *Hopefully* this will work around temporary spates of there
        being too many connections to the database.  (If everybody is
        obeying the request to not hold database connections open too
        long.)  If you don't want it to do this, pass the optional
        parameter sleepmax=0. to the constructor.

        Parameters
        ----------
          con : psycopg.Connection, psycopg.Cursor, PGDB, or None
            If None (the default), will make a new connection, and will
            roll back and close it when done.  If not None, then will
            instead wrap this connection; when close() is called, or
            when the context manager that created this object ends, will
            roll back and close the connection.  However, if con is not
            None, then the assumption is that somebody else is managing
            the connection, so will not rollback or close.

          dictcursor : bool, default False
            If True, then the cursor uses psycopg.rows.dict_row as its
            row factory.  execute() will return a list of dictionaries,
            with each element of the list being one row of the result.
            If False, then execute returns two lists: a list of tuples
            (the rows) and a list of strings (the column names).

          sleept, sleepmin, sleepfac, sleepfuzz, sleepmax : passed to rkwebutil.retry_with_sleep
            If it needs to make a new connection to the database, and
            the connection fails because of a psycopg.OperationalError,
            it will retry, configured by these values.  They default
            to sleept=0.25 (seconds), sleepmin=0.125 (seconds), sleepfac=2,
            sleepfuz=0.1, sleepmax=4.0 (seconds).

        """

        made_a_new_PGDB = True
        if con is not None:
            if isinstance( con, PGDB ):
                self.con = con.con
                self.timings = con.timings
                self.echoqueries = con.echoqueries
                self.alwaysexplain = con.alwaysexplain
                self.alwaysanalyze = con.alwaysanalyze
                self.params = con.params.copy()
                made_a_new_PGDB = False
            elif isinstance( con, ( psycopg.Connection, psycopg.Cursor ) ):
                self.con = con if isinstance( con, psycopg.Connection ) else con.connection
                info = self.con.info
                self.params = { 'host': info.host,
                                'port': info.port,
                                'dbname': info.dbname,
                                'user': info.user,
                                'password': info.password,
                                'client_encoding': info.parameter_status( 'client_encoding' )
                               }
            else:
                raise TypeError( f"con must be None, a PGDB, a psycopg.Connection, or a psycopg.Cursor, "
                                 f"not a {type(con)}" )
            self._con_is_mine = False
        else:
            if any( x is None for x in (host, dbname, user) ):
                if not all( x is None for x in (host, dbname, user ) ):
                    rkLogger.warning( "Passed some but not all of host, dbname, user; ignoring what was passed." )
                self.params = PGDB._params.copy()
            else:
                self.params = { 'host': host,
                                'port': port,
                                'dbname': dbname,
                                'user': user,
                                'client_encoding': client_encoding
                               }
                if password is not None:
                    self.params['password'] = password
                elif password_file is not None:
                    with open( password_file ) as ifp:
                        self.params['password'] = ifp.readline().strip()
                else:
                    raise ValueError( "If you give host, dbname, and user, you must also give "
                                      "either password or password_file" )
                if set_default_connection_info:
                    PGDB.set_connection_info( **self.params )

            if any( v is None for v in self.params.values() ):
                raise RuntimeError( "Not enough information to connect to the database." )

            connector = functools.partial( psycopg.connect, **self.params )
            sleept = sleept if sleept is not None else PGDB._sleept
            sleepmin = sleepmin if sleepmin is not None else PGDB._sleepmin
            sleepfac = sleepfac if sleepfac is not None else PGDB._sleepfac
            sleepfuzz = sleepfuzz if sleepfuzz is not None else PGDB._sleepfuzz
            sleepmax = sleepmax if sleepmax is not None else PGDB._sleepmax
            self.con = retry_with_sleep( connector, sleepmin=sleepmin, sleept=sleept, sleepfac=sleepfac,
                                         sleepfuzz=sleepfuzz, sleepmax=sleepmax,
                                         failmessage=( f"to connect to database {self.params['dbname']} "
                                                       f"on {self.params['host']}" ),
                                         accept_exceptions=psycopg.OperationalError )
            self._con_is_mine = True

        if made_a_new_PGDB:
            self.timings = PGDBTimings()
            self.echoqueries = echoqueries if echoqueries is not None else PGDB._echoqueries
            self.alwaysexplain = alwaysexplain if alwaysexplain is not None else PGDB._alwaysexplain
            self.alwaysanalyze = alwaysanalyze if alwaysanalyze is not None else PGDB._alwaysanalyze

        self.dictcursor = dictcursor
        self.remake_cursor()


    def __enter__( self ):
        return self

    def __exit__( self, type, value, traceback ):
        self.close()

    def remake_cursor( self, dictcursor=None ):
        """Recreate the cursor used for database communication.

        Parameters
        ----------
          dictcursor : bool, default None
            If None, will make a cursor that returns dictionaries
            (vs. tuples) for rows based on what was passed to the
            dictcursor argument of the DBCon constructor.  If True,
            makes a cursor that will cause execute() to return a list of
            dictionaries.  If False, makes a cursor that will cause
            execute() to return two lists; the first is a list of tuples
            (the rows), the second is a list of strings (the column
            names).

        """
        self.curcursorisdict = self.dictcursor if dictcursor is None else dictcursor
        if self.curcursorisdict:
            self.cursor = self.con.cursor( row_factory=psycopg.rows.dict_row )
        else:
            self.cursor = self.con.cursor( row_factory=psycopg.rows.tuple_row )


    def close( self ):
        """Rolls back and closes the connection if appropriate.

        If you did stuff you want kept, make sure to call commit.

        If the constructor was called with con=None, then the connection
        will be rolled back.  If the constructor was callled with a
        non-None none, then this method does nothing.  (In the latter case,
        this PGDB object is wrapping a connection that was made externally,
        so whoever made it is responsible for rolling back and closing.)

        """
        if self._con_is_mine:
            self.con.rollback()
            self.con.close()


    def rollback( self ):
        """Rollback any ongoing transaction.

        Also be all cavalier about python function calling overhead.

        """
        self.con.rollback()


    def commit( self ):
        """Commit changes to the database.

        Call this if you've done any INSERT or UPDATE or similar
        commands that change the database, and you want your commands to
        stick.

        """
        t0 = time.perf_counter()
        self.con.commit()
        t1 = time.perf_counter()
        self.timings.last_commit_time = t1 - t0
        self.timings.tot_commit_time += t1 - t0
        self.remake_cursor( self.curcursorisdict )  # ...is this necessary?


    def execute_nofetch( self, q, subdict=None, echo=None, explain=None, analyze=None ):
        """Runs a query where you don't expect to fetch results.

        Parameters are the same as execute(), except for analyze, which
        works just like explain, only it does "EXPLAIN ANALYZE" rather
        than just "EXPLAIN".  Returns nothing.

        """

        t0 = time.perf_counter()

        alreadydid = False
        if not isinstance( q, ( sql.SQL, sql.Composed ) ):
            q = sql.SQL( q )

        if rkLogger.getEffectiveLevel() <= logging.DEBUG:
            echo = echo if echo is not None else self.echoqueries
            explain = explain if explain is not None else self.alwaysexplain
            analyze = analyze if analyze is not None else self.alwaysanalyze
            if echo:
                rkLogger.debug( f"Sending query\n{q.as_string()}\nwith substitutions: {subdict}" )

            nl = '\n'
            if explain and ( not analyze ):
                rkLogger.debug( "Explaining..." )
                self.cursor.execute( sql.SQL("EXPLAIN ") + q, subdict )
                rows = self.cursor.fetchall()
                dex = 'QUERY PLAN' if self.curcursorisdict else 0
                rkLogger.debug( f"Query plan:\n{nl.join([r[dex] for r in rows])}" )
            elif analyze:
                rkLogger.debug( "Doing EXPLAIN ANALYZE..." )
                self.cursor.execute( sql.SQL("EXPLAIN ANALYZE ") + q, subdict )
                alreadydid = True
                rows = self.cursor.fetchall()
                dex = 'QUERY PLAN' if self.curcursorisdict else 0
                rkLogger.debug( f"Query plan:\n{nl.join([r[dex] for r in rows])}" )

        # NOTE: if we ran with EXPLAIN ANALYZE, any side effects of the query happened!
        # So don't run the query again.  This is why execute() forces analyze to
        # be false, because you can't EXPLAIN ANALYZE the query and get the results
        # all in one call.
        if not alreadydid:
            self.cursor.execute( q, subdict )

        if ( rkLogger.getEffectiveLevel() <= logging.DEBUG ) and ( echo or explain ):
            rkLogger.debug( "Query complete." )

        t1 = time.perf_counter()
        self.timings.last_query_time = t1 - t0
        self.timings.tot_query_time += t1 - t0

    def execute( self, q, subdict=None, echo=None, explain=None ):
        """Runs a query, and returns either (rows, columns) or just rows.

        Parmaeters
        ----------
          q : str or sql.SQL (or a subclass thereof)
            The query.  Use %(var)s in the string for a substitution, if
            necessary.  The key "var" must then show up in subdict.

          subdict : dict
            Substitution dictionary. For every %(var)s that shows up in
            q, there must be a key "var" in this dictionary with the
            value to be substituted.  Extra keys are ignored.  Do not
            pass this if q is a Composed; in that case, you've already
            built in the substitutions.

          echo : bool, default None
            If True, echo queries before sending them.  If False, don't.
            If None, use the default initialized at PGDB construction.

          explain : bool, default None
            If True, before running the query run an EXPLAIN on it and
            send the output to debug logging.  If False, don't.  If
            None, use the default initialized at PGDB construction.

            WARNING: use of this makes you susceptible to SQL injection
            attacks if you aren't completely and totally confident about
            where your SQL came from.  Do not get bobby tablesed!

        Returns
        -------
          If the current cursor is a dict cursor, returns a list of dictionaries.

          If the current cursor is not a dict cursor, returns two lists.
          The first is a list of lists, with the rows pulled from the
          dictionary.  The second is a list of column names.

        """
        echo = echo if echo is not None else self.echoqueries
        explain = explain if explain is not None else self.alwaysexplain

        self.execute_nofetch( q, subdict, echo=echo, explain=explain, analyze=False )
        if self.curcursorisdict:
            if self.cursor.description is None:
                return None
            else:
                if ( echo or explain ):
                    rkLogger.debug( "Fetching..." )
                t0 = time.perf_counter()
                rval = self.cursor.fetchall()
                t1 = time.perf_counter()
                self.timings.last_fetch_time = t1 - t0
                self.timings.tot_fetch_time += t1 - t0
                if ( echo or explain ):
                    rkLogger.debug( "...fetched" )
                return rval
        else:
            if self.cursor.description is None:
                return None, None
            if ( echo or explain ):
                rkLogger.debug( "Fetching..." )
            t0 = time.perf_counter()
            rows = self.cursor.fetchall()
            cols = [ desc[0] for desc in self.cursor.description ]
            t1 = time.perf_counter()
            self.timings.last_fetch_time = t1 - t0
            self.timings.tot_fetch_time += t1 - t0
            if ( echo or explain ):
                rkLogger.debug( "...fetched" )
            return rows, cols


# ======================================================================
# ogod, it's like I'm writing my own ORM, and I hate ORMs
#
# But, two things.  (1) I'm writing it, so I know actually what it's
#   doing on the backend with the PostgreSQL queries, (2) I'm not trying
#   to create a whole new language to learn in place of SQL, I still
#   intend mostly to just use SQL, and (3) sometimes it's worth
#   re-inventing the wheel so that you get just a wheel (and also so
#   that you really get a wheel and not massive tank treads that you are
#   supposed to think acts like a wheel).
#
# These classes share a lot of DNA with ColumnMeta and DBBase in FASTDB
#   ( https://github.com/LSSTDESC/FASTDB )
#   which is under the LBNL BSD Variance license
# and with the same classes in the romansnpit-snappl
#   ( https://github.com/Roman-Supernova-PIT/snappl/ )
#   which is under the 3-clause BSD License

class ColumnMeta:
    """Information about a table column.

    An object has properties:
      column_name
      data_type
      has_default
      is_generated
      identity_generation
      is_nullable
      element_type
      pytype

    (They can also be read as if the object were a dictionary.)

    It has methods

      py_to_pg( pyobj )
      pg_to_py( pgobj )

    This class does not support tables with multidimensional arrays;
    you will get unexpected behavior and/or crashes if you try.

    """

    # A dictionary of "<type">: <2-element tuple>
    # The key is the postgres type.
    # The first element of the tuple is a function that converts a python object
    #   to something you can feed to postgres (via something like cursor.execute).
    # The second element of the tuple is a function that converts what you get
    #   from postgres (via something like cursor.fetchone()) to the right type of python object.
    # If a function is "None", it means the identity function.  (So 0=1, P=NP, and Δs<0.)
    #
    # This is not meant to be a type enforcer.  If you give the wrong types when constructing
    #   a query, you will get SQL errors.

    typeconverters = {
        'smallint':          ( None, np.int16 ),
        'integer':           ( None, np.int32 ),
        'bigint':            ( None, np.int64 ),
        'real':              ( None, np.float32 ),
        'double precision':  ( None, np.float64 ),
        'jsonb':             ( psycopg.types.json.Jsonb, None )
    }

    def __init__( self, column_name=None, data_type=None, has_default=False, is_generated=False,
                  identity_generation=None, is_nullable=None, element_type=None, py_to_pg=None, pg_to_py=None ):
        self.column_name = column_name
        self.data_type = data_type
        self.has_default = has_default
        self.is_generated = is_generated
        self.identity_generation = identity_generation
        self.is_nullable = is_nullable
        self.element_type = element_type

        typ = self.element_type if self.data_type == "ARRAY" else self.data_type
        if typ in self.typeconverters:
            py_to_pg = py_to_pg if py_to_pg is not None else self.typeconverters[ typ ][0]
            pg_to_py = pg_to_py if pg_to_py is not None else self.typeconverters[ typ ][1]
        self.py_to_pg = functools.partial( self._py_to_pg, py_to_pg )
        self.pg_to_py = functools.partial( self._pg_to_py, pg_to_py )


    def __getitem__( self, key ):
        return getattr( self, key )

    @property
    def insertable( self ):
        return not self.is_generated

    @property
    def updatable( self ):
        return ( not self.is_generated ) and ( self.identity_generation != 'ALWAYS' )


    def _py_to_pg( self, elemconverter, pyobj ):
        if ( elemconverter is not None ) and ( pyobj is not None ):
            if ( self.data_type == "ARRAY" ):
                if not isseq( pyobj ):
                    raise TypeError( "ARRAY column got a non-sequence python value to convert!" )
                return [ None if p is None else elemconverter(p) for p in pyobj ]
            else:
                return elemconverter( pyobj )
        else:
            if isinstance( pyobj, np.ndarray ):
                return pyobj.tolist()
            else:
                return pyobj


    def _pg_to_py( self, elemconverter, pgobj ):
        if ( elemconverter is not None ) and ( pgobj is not None ):
            if ( self.data_type == "ARRAY" ):
                return [ None if p is None else elemconverter(p) for p in pgobj ]
            else:
                return elemconverter( pgobj )
        else:
            return pgobj


    def __repr__( self ):
        if self.data_type == 'ARRAY':
            return f"ColumnMeta({self.column_name}) [ARRAY({self.element_type})]"
        else:
            return f"ColumnMeta({self.column_name}) [{self.data_type}])"


class DBBase:
    """A base class from which all other table classes derive themselves.

    Assumes that the PGDB class has had set_connection_info called
    (either explicitly, or through an instantiation with
    set_default_connection_info=True).

    All subclasses must include:

      __tablename__ = "<name of table in database>"
      _pk = <list>

    _pk must be a list of strings with the names of the primary key
    columns.  Usually (but not always) this will be a single-element
    list.

    If the table is not in the "public" schema (or otherwise in
    Postgres' search_path), then the subclass should also include:

      __tableschema__ = "<table schema in database>"

    Subclasses may also optionally include a classproperty
    colconverters.  This is a dict of

       column_name : ( py_to_pg, pg_to_py )

    where py_to_pg is a function that takes a python value and turns it
    into something you can throw to postgres, and pg_to_py is a function
    that takes what you get from postgres and turns it into what you
    want the object property to be.  For ARRAY columns, these should be
    converters for individual elements of the array (i.e. never make
    pg_to_py "list".)  Either may be None, in which case a default is
    used.  This is often not necessary, as psycopg will do most of what
    you want, and the ColumnMeta class already has something that will
    encode things to what postgres wants for jsonb columns.

    This class does not support classes with multidimensional arrays;
    you will get unexpected behavior and/or crashes if you try.

    """

    __tableschema__ = None
    colconverters = {}

    # Note: @cached_classproperty keeps a separate cache
    #  for every subclass.
    @cached_classproperty
    def table_identifier( cls ):
        if cls.__tableschema__ is None:
            return sql.Identifier( cls.__tablename__ )
        else:
            return sql.Identifier( cls.__tableschema__, cls.__tablename__ )

    @cached_classproperty
    def tablemeta( cls ):
        """A dictionary of column_name : ColumnMeta."""
        return cls._load_table_meta()

    @property
    def pks( self ):
        """A list of the values of the primary keys of this object."""
        return [ getattr( self, k ) for k in self._pk ]

    @property
    def pgpks( self ):
        """A list of the values of the primary keys of this object, suitable for sending to postgres."""
        return [ self.tablemeta[k].py_to_pg( getattr(self, k) ) for k in self._pk ]

    @classmethod
    def _load_table_meta( cls ):
        # Never call this; just use the tablemeta class property.

        with PGDB( dictcursor=True ) as con:
            cols = con.execute( sql.SQL( textwrap.dedent(
                """\
                SELECT c.column_name, c.data_type, c.is_nullable,
                       (c.column_default IS NOT NULL OR c.is_identity='YES') AS has_default,
                       (c.is_generated<>'NEVER') AS is_generated, c.identity_generation,
                       e.data_type AS element_type
                FROM information_schema.columns c
                LEFT JOIN information_schema.element_types e
                  ON ( (c.table_catalog, c.table_schema, c.table_name,
                        'TABLE', c.dtd_identifier)
                       =(e.object_catalog, e.object_schema, e.object_name,
                         e.object_type, e.collection_type_identifier) )
                WHERE {where}
                """
            ) ).format( where=sql.SQL( "table_name={tab}" if cls.__tableschema__ is None
                                       else "table_name={tab} AND table_schema={schema}"
                                      ).format( tab=cls.__tablename__, schema=cls.__tableschema__ ) ) )

        tablemetadict = { c['column_name']: c for c in cols }

        if len( cls.colconverters ) > 0:
            for col, metadict in tablemetadict.items():
                if col in cls.colconverters:
                    metadict['py_to_pg'] = cls.colconverters[ col ][0]
                    metadict['pg_to_py'] = cls.colconverters[ col ][1]

        tablemeta = { k: ColumnMeta( **v ) for k, v in tablemetadict.items() }

        return tablemeta


    def _set_self( self, _vals, _cols, _noconvert=False, **kwargs ):
        vals = _vals
        cols = _cols

        for col, meta in self.tablemeta.items():
            setattr( self, col, None )

        mycols = set( self.tablemeta.keys() )

        if isseq( vals ):
            if ( ( not isseq( cols ) ) or ( len(cols) != len(vals) )
                 or ( not all( isinstance( c, str ) for c in cols ) ) ):
                raise TypeError( "If vals is a list, cols must be a list of strings of the same length." )
            givenkeys = set( cols )
            if not givenkeys.issubset( mycols ):
                raise TypeError( f"Unknown column names in cols: {', '.join(givenkeys - mycols) }" )

            for k, v in zip( cols, vals ):
                if _noconvert:
                    setattr( self, k, v )
                else:
                    setattr( self, k, self.tablemeta[k].pg_to_py( v ) )

        else:
            if ( not isinstance( vals, collections.abc.Mapping ) ) and ( vals is not None ):
                raise TypeError( f"Invalid type for vals: {type(vals)}" )

            if cols is not None:
                raise ValueError( "cols must be None when vals is a dict or None" )

            if isinstance( vals, collections.abc.Mapping ):
                if len( kwargs ) > 0:
                    raise TypeError( f"Unknown arguments: {', '.join(kwargs.keys()) }" )
            else:
                vals = kwargs

            givenkeys = set( vals.keys() )
            if not givenkeys.issubset( mycols ):
                raise TypeError( f"Unknown columns: {', '.join(givenkeys - mycols)}" )

            for k, v in vals.items():
                if _noconvert:
                    setattr( self, k, v )
                else:
                    setattr( self, k, self.tablemeta[k].pg_to_py( v ) )


    def __init__( self, _vals=None, _cols=None, _noinit=False, _noconvert=True, **kwargs ):
        """Create an object with properties based on the database table columns.

        There are three ways to do this:

            <class>( vals )
               vals is a dictionary of properties to set in the current object

            <class>( vals, cols )
               Set properties in the current object from cols with values from vals.

            <class>( **kwargs )
               Set properties in the current object from **kwargs.  (Of
               course, you can do prop1=val1, prop2=val2, ... in place
               of **kwargs.)

        The last one will not work if the table has a colum named _vals,
        _cols, _noinit, or _noconvert.

        NOTE: object properties will *not* have database defaults; ones
        you don't specify will be initialized to None.  You can do
        insert() with refresh=True to populate those fields when you
        create the database table row.

        Parameters
        ----------
          _vals : dict, list, or None
            If a dict, then set properties in the current object with
            names from the keys and values from the values of the dict.
            If a list, then set properties in the current object with
            names from cols and values from vals; the two lists must
            have the same length.

          _cols : list or None
            Must be None if vals is not a list; required if vals is a
            list, in which case it must be a list of strings with the
            same length as vals.

          _noconvert : bool, default True
            If True, assign the values in vals directly to the
            properties of self whose names are in cols.  If False,
            then vals will be run through the type converters for the
            columns, if any, to convert postgres types to python types.
            Set this to False if you're passing cols and vals as the
            direct output of a SQL SELECT or PGDB.execute().

          **kwargs : additional arguments
            In addition to passing vals (and possibly cols), you can pass the
            properties to be set in the object as named parameters to
            __init__.  These will only be used if vals is None.

          _noinit : bool
            Don't actually initialize the object.  Use this if you just
            need an object and don't have any cols or vals to pass right
            now.  This is probably hardly ever useful, but there are all
            kinds of python games you might play.

        """

        if not _noinit:
            self._set_self( _vals, _cols, _noconvert=_noconvert, **kwargs )


    def to_dict( self, columns=None, dbcon=None ):
        """Return a dictionary with the database fields."""

        if columns is not None:
            if any( c not in self.tablemeta for c in columns ):
                raise ValueError( f"Not all of the columns in {columns} are in the table" )
        else:
            columns = self.tablemeta.keys()

        return { col: getattr( self, col, None ) for col in columns }


    @property
    def _format_values( self ):
        return self._get_format_values()


    def _get_format_values( self, columns=None, nopk=False, forupdate=False ):
        """Create a dictionary for use with ** in a sql.SQL(...).format() call.

        The columns that are included in the dictionary interacts with default
        columns in a potentially confusing way.

        IF self does NOT have an attribute corresponding to a column, then
        that column will not be in the returned dictionary.

        IF self.{column} is None, and the table has a default that is *not*
        NULL, that column will not be in the returned dictionary.

        In other words, if self.{column} doesn't exist, or self.{column} is
        None, it means that the actual table column will get the PostgreSQL
        default value when this subdict is used (assuming the query is constructed
        using only the keys of the subdict).

        (It's not obvious that this is the best behavior; see comment in
        method source.)

        Parameters
        ----------
          columns : list of str, optional
            If given, include these columns in the returned subdict; by
            default, include all columns from the table.  (But, not all
            columns may actually be in the returned subdict; see above.)  If
            the list includes any columns that don't actually exist for the
            table, an exception will be raised.

          nopk : bool, default False
            Do not include primary keys.  Use this if you intend to
            feed the result to an UPDATE.

          forupdate : bool, default False
            Normally, omits columns that aren't insertable, thus
            returning a dictionary suitable for INSERT.  If forupdate is
            True, instead omit columns that aren't updatable.

        Returns
        -------
          dict of { column_name (str): value }

        """

        subdict = {}
        if columns is not None:
            if not set(columns).issubset( set(self.tablemeta.keys() ) ):
                raise ValueError( f"Unknown columns {','.join(set(columns) - set(self.tablemeta.keys()))}" )
        else:
            columns = self.tablemeta.keys()

        for col in columns:
            val = getattr( self, col, None )
            meta = self.tablemeta[col]
            if ( not ( meta.updatable if forupdate else meta.insertable ) ) or ( nopk and ( col in self._pk ) ):
                continue
            if val is None:
                # What to do when val is None is not necessarily obvious.  There are a couple
                #  of possibilities:
                # (1) We really want to set this field to NULL in the database
                # (2) It just hasn't been set yet in the object, so we want the
                #     database row to keep what it has, or (in the case of an insert)
                #     get the default value.
                # How to know which is the case?  Assume that if the column default is NULL
                # (or the column has no default) then we're in case (1), otherwise we're in case (2).
                if not self.tablemeta[col].has_default:
                    subdict[ col ] = None
            else:
                subdict[ col ] = self.tablemeta[ col ].py_to_pg( val )

        return subdict


    _pk_query_where_where_re = re.compile( r'^\s*(WHERE|AND|OR)?\s*$' )


    @classmethod
    def _construct_pk_query_where( cls, *args, where="WHERE", me=None ):
        if ( not isinstance( where, str ) ) or ( not cls._pk_query_where_where_re.search( where ) ):
            raise ValueError( f"Invalid where {where}" )
        sp = sql.SQL( " " if len(where) > 0 else "" )

        if me is not None:
            if len(args) > 0:
                raise ValueError( "Can't pass both me and arguments" )
            args = me.pgpks
        else:
            if len(args) != len( cls._pk ):
                raise ValueError( f"{cls.__tablename__} has a {len(cls._pk)}-element "
                                  f"{'compound ' if len(cls._pk)>1 else ''}primary key, but "
                                  f"you passed {len(args)} values" )
            args = [ cls.tablemeta[k].py_to_pg(v) for k, v in zip( cls._pk, args ) ]


        q = sql.SQL( "{where}{sp}{omg}" ).format( where=sql.SQL( where ), sp=sp,
                                                  omg=sql.SQL( " AND " )
                                                  .join( [ sql.SQL( "{k}={v}" ).format( k=sql.Identifier(k), v=v )
                                                           for k, v in zip( cls._pk, args ) ] ) )

        return q


    @property
    def pk_where( self ):
        return self._construct_pk_query_where( me=self )


    @classmethod
    def get( cls, *args, pgdb=None ):
        """Get an object from a table row with the specified primary key(s)."""

        q = sql.SQL( "SELECT * FROM {tab} {where}"
                    ).format( tab=cls.table_identifier, where=cls._construct_pk_query_where( *args ) )
        with PGDB( pgdb ) as pgdb:
            rows, cols = pgdb.execute( q )

        if len(rows) > 1:
            raise RuntimeError( f"Found multiple rows of {cls.__tablename__} with primary keys {args}; "
                                f"this should never happen." )
        if len(rows) == 0:
            return None

        return cls( rows[0], cols, _noconvert=False )


    @classmethod
    def get_batch( cls, pks, pgdb=None ):
        """Get a list of objects based on primary keys.

        Arguments
        ---------
          pks : list of lists
            Each element of the list must be a list whose length matches
            the length of self._pk.

            (If self._pk has length one, this could instead be a list of
            values.)

        Returns
        -------
          list of objects
            Each object will be an instance of the class this class
            method was called on.

        """

        if not isseq(pks):
            raise TypeError( "Must pass a list of primary keys to get_batch" )

        pconvs = [ cls.tablemeta[k].py_to_pg for k in cls._pk ]
        if len(cls._pk) == 1:
            if not all( ( not isseq(p) ) or ( len(p) == 1 ) for p in pks ):
                raise ValueError( f"{cls.__tablename__} has a single primary key, but you passed "
                                  f"some multiple-key values to get_batch" )
            pks = [ [ pconv(onep) for pconv, onep in zip(pconvs, p) ] if isseq(p)
                    else [ pconvs[0](p) ]
                    for p in pks ]
        else:
            if not all( isseq(p) and ( len(p) == len(cls._pk) ) for p in pks ):
                raise ValueError( f"{cls.__tablename__} has a {len(cls._pk)}-element primary key, but "
                                  f"not everything you passed to get_batch has that many elements." )
            pks = [ [ pconv(onep) for pconv, onep in zip(pconvs, p) ] for p in pks ]

        collist = sql.SQL(",").join( sql.Identifier(c) for c in cls._pk )
        joincond = sql.SQL(" AND ").join( [ sql.SQL( "t.{pk}={tab}.{pk}" ).format( tab=cls.table_identifier,
                                                                                   pk=sql.Identifier(c) )
                                          for c in cls._pk ] )
        mess = sql.SQL(", ").join( ( sql.SQL("(") + sql.SQL(",").join(p) + sql.SQL(")") ) for p in pks )

        q = sql.SQL( "SELECT * FROM {tab} JOIN (VALUES {mess}) AS t({collist}) ON {joincond}"
                    ).format( tab=cls.table_identifier, mess=mess, collist=collist, joincond=joincond )

        with PGDB( pgdb ) as pgdb:
            rows, cols = pgdb.execute( q )
            objs = [ cls( row, cols, _noconvert=False ) for row in rows ]

        return objs

    @classmethod
    def getbyattrs( cls, pgdb=None, **attrs ):
        """Get the list of objects whose columns match the values in the arguments.

        This will not work for array-typed columns (and is fraught for
        jsonb-typed columns).  In that case, it's probably better to
        just write your own query.

        For each keyword argument, the keyword matches a database
        column.  If the value is a scalar, it means that column must
        have that value.  If the value is a list (or other sequence), it
        means that column must have any of the values in the array.

        Returned objects match all columns corresponding to keyword
        arguments.  (That is: it's an AND between different arguments,
        but an OR within one argument if the argument value is a list.)

        """
        if len(attrs) == 0:
            raise ValueError( "No attributes to search by." )

        attrconds = []
        for col, val in attrs.items():
            if isseq(val):
                if len(val) == 0:
                    raise ValueError( f"Passed a 0-length list for {col}, don't do that.  If you want it "
                                      f"to be NULL, pass {col}=None.  If you don't want any results, then "
                                      f"just don't call this function." )
                if any( v is None for v in val ):
                    if all( v is None for v in val ):
                        cond = sql.SQL( "{col} IS NULL" )
                    else:
                        cond = sql.SQL( "({col} in ({vals}) OR {col} IS NULL)" )
                else:
                    cond = sql.SQL( "{col} in ({vals})" )
                cond = cond.format( col=sql.Identifier(col),
                                    vals=sql.SQL(",").join( [cls.tablemeta[col].py_to_pg(v)
                                                             for v in val if v is not None ] ) )
                attrconds.append( cond )
            else:
                attrconds.append( sql.SQL( "{col} IS NULL " if val is None else "{col}={val}" )
                                  .format( col=sql.Identifier(col), val=cls.tablemeta[col].py_to_pg(val) ) )

        q = sql.SQL( "SELECT * FROM {tab} WHERE {conds}"
                    ).format( tab=cls.table_identifier,
                              conds=sql.SQL( " AND " ).join( attrconds ) )

        with PGDB( pgdb, dictcursor=False ) as pgdb:
            rows, cols = pgdb.execute( q )
            objs = [ cls( row, cols, _noconvert=False ) for row in rows ]

        return objs


    def refresh( self, pgdb=None ):
        q = sql.SQL( "SELECT * FROM {tab} {where}" ).format( tab=self.table_identifier, where=self.pk_where )

        with PGDB( pgdb, dictcursor=False ) as con:
            rows, cols = con.execute( q )

        if len(rows) > 1:
            raise RuntimeError( f"Found more than one row in {self.__tablename__} with primary keys "
                                f"{self.pks}; this probably shouldn't happen." )
        if len(rows) == 0:
            raise ValueError( f"Failed to find row in {self.__tablename__} with primary keys {self.pks}" )

        self._set_self( rows[0], cols )


    def insert( self, pgdb=None, refresh=True, nocommit=False ):
        fvals = self._format_values
        if len( fvals ) == 0:
            q = sql.SQL( "INSERT INTO {tab} DEFAULT VALUES RETURNING *" ).format( tab=self.table_identifier )
        else:
            keys, vals = map( list, zip( *(fvals.items()) ) )
            q = sql.SQL( "INSERT INTO {tab}({keys}) OVERRIDING SYSTEM VALUE VALUES ({vals}) RETURNING *"
                        ).format( tab=self.table_identifier,
                                  keys=sql.SQL(',').join( sql.Identifier(k) for k in keys ),
                                  vals=sql.SQL(',').join( vals ) )
        with PGDB( pgdb ) as con:
            rows, cols = con.execute( q )
            if len(rows) != 1:
                raise ValueError( "Got multiple rows back from insert; this should never happen." )
            if refresh:
                self._set_self( rows[0], cols, _noconvert=False )
            if not nocommit:
                con.commit()


    def delete_from_db( self, pgdb=None, nocommit=False ):
        with PGDB( pgdb ) as pgdb:
            pgdb.execute( sql.SQL( "DELETE FROM {tab} {where}" )
                          .format( tab=self.table_identifier, where=self.pk_where ) )
            if not nocommit:
                pgdb.commit()


    def update( self, pgdb=None, refresh=False, nocommit=False ):
        """Update the database to match what's in the object.

        Note that handling of fields that are None is complex.  It's not
        clear if a None (or missing) field means you want NULL in the
        database, or you don't want anything done in the database.  If
        the field has a default in the database that is *not* NULL, then
        this field is *not* included in the update.  If the field in the
        database is default NULL, then the field *is* included in the
        update.

        The assumption is that if there's a non-NULL default in the
        database, then probably the field should never be NULL.  This is
        not a perfect assumption; think about whether we should be
        checking if the column is nullable, and if the behavior should
        change.  In the mean time, it is what it is.

        """
        subs = self._get_format_values( nopk=True, forupdate=True )
        if len(subs) == 0:
            rkLogger.warning( "No columns would have been updated, doing nothing." )
            return

        with PGDB( pgdb ) as pgdb:
            rows, cols = pgdb.execute( sql.SQL( "UPDATE {tab} SET {mess} {where} RETURNING *" )
                                       .format( where=self.pk_where, tab=self.table_identifier,
                                                mess=sql.SQL(",").join( sql.SQL( "{k}={v}" )
                                                                        .format( k=sql.Identifier(k), v=v )
                                                                        for k, v in subs.items() )
                                               ) )
            if len(rows) == 0:
                raise ValueError( f"Got no rows back from update of {self.__tablename__} "
                                  f"with primary keys {self.pks}.  Either this row does not exist, "
                                  f"or another process deleted it (or changed the primary keys) "
                                  f"at ~the same time." )
            if len(rows) != 1:
                pgdb.rollback()
                raise ValueError( f"Got multiple rows back from update of {self.__tablename__} "
                                  f"with primary keys {self.pks}.  This should never happen." )
            if refresh:
                self._set_self( rows[0], cols, _noconvert=False )
            if not nocommit:
                pgdb.commit()


    def upsert( self, pgdb=None, refresh=False, nocommit=False ):
        """Update the database to match what's in the object, creating the row if it doesn't exist.

        Columns which are None and have a default are left unchanged in
        the database, and get their default on insert.  If
        refresh=True, the object will have those properties updated to the
        default from the database.

        """

        subs = self._get_format_values()
        setcols = [ c for c in subs.keys() if self.tablemeta[c].updatable ]
        if len( setcols ) == 0:
            # Nothing to change, but DO UPDATE needs a SET for RETURNING to give us
            #   the existing row.  Pick an arbitrary updatable column and set it to itself.
            anycol = next( ( c for c, m in self.tablemeta.items() if m.updatable ), None )
            if anycol is None:
                raise RuntimeError( f"{self.__tablename__} has no updatable columns; upsert won't work." )
            conflict = sql.SQL( "{c}={tab}.{c}" ).format( c=sql.Identifier(anycol), tab=self.table_identifier )
        else:
            conflict = sql.SQL(",").join( sql.SQL( "{c}=EXCLUDED.{c}").format( c=sql.Identifier(c) )
                                          for c in setcols )

        if len(subs) == 0:
            q = sql.SQL( "INSERT INTO {tab} DEFAULT VALUES RETURNING *" ).format( tab=self.table_identifier )
        else:
            q = sql.SQL( textwrap.dedent(
                """\
                INSERT INTO {tab}({fields})
                OVERRIDING SYSTEM VALUE
                VALUES ({vals})
                ON CONFLICT ({pks}) DO UPDATE SET {conflict}
                RETURNING *
                """
            )  ).format( tab=self.table_identifier,
                         fields=sql.SQL(",").join( sql.Identifier(c) for c in subs.keys() ),
                         pks=sql.SQL(",").join( sql.Identifier(p) for p in self._pk ),
                         vals=sql.SQL(",").join( subs.values() ),
                         conflict=conflict )
        with PGDB( pgdb ) as pgdb:
            rows, cols = pgdb.execute( q )
            if len(rows) == 0:
                raise ValueError( f"Got no rows back from an upsert of {self.__tablename__} with primary keys "
                                  f"{self.pks}.  This is alarming." )
            elif len(rows) > 1:
                raise ValueError( f"Got multiple rows back from an upsert of {self.__tablename__} with primary keys "
                                  f"{self.pks}.  This should never happen." )

            else:
                if refresh:
                    self._set_self( rows[0], cols, _noconvert=False )
                if not nocommit:
                    pgdb.commit()


    @classmethod
    def bulk_insert_or_upsert( cls, data, upsert=False, assume_no_conflict=False,
                               pgdb=None, nocommit=False ):
        """Try to efficiently insert a bunch of data into the database.

        ROB TODO DOCUMENT QUIRKS

        Parmeters
        ---------
          data: dict or list
            Can be one of:
              * a list of dicts.  The keys in all dicts (including order!) must be the same
              * a dict of lists.  This is the safest one to use.
              * a list of objects of type cls

             Warning : in the case of a list of objects, it assumes that
             all properties in the first object in the list that are
             None and that do *not* have a database default of None are
             going to be None for *all* of the objects.  If this is not
             the case, don't use this form.

             In the first two cases, generated columns are ignored.

             If there are values for columns that have ALWAYS identity
             values, what you've passed will override (using "OVERRIDING
             SYSTEM VALUE").

          upsert: bool, default False
             If False, then objects whose primary key is already in the
             database will be ignored.  If True, then objects whose
             primary key is already in the database will be updated with
             the values in dict.  (SQL will have ON CONFLICT DO NOTHING
             if False, ON CONFLICT DO UPDATE if True.)

          assume_no_conflict: bool, default False
             Usually you just want to leave this False.  There are
             obscure kludge cases (e.g. if you're playing games and have
             removed primary key constraints and you know what you're
             doing-- this happens in load_snana_fits.py, for instance)
             where the conflict clauses cause the sql to fail.  Set this
             to True to avoid having those clauses.

          nocommit : bool, default False
             This one is very scary and you should only use it if you
             really know what you're doing.  If this is True, not only
             will we not commit to the database, but we won't copy from
             the table temp_bulk_upsert to the table of interest.  It
             doesn't make sense to set this to True unless you also
             pass a dbcon.  This is for things that want to do stuff to
             the temp table before copying it over to the main table, in
             which case it's the caller's responsibility to do that copy
             and commit to the database.

             nocommit requires you to pass a pgdb; otherwise, the temp
             table won't survive the function call.

        Returns
        -------
           int OR sql.Composed
             If nocommit=False, returns the number of rows actually
             inserted (which may be less than len(data)).

             If nocommit=True, returns the sql.Composed statement you
             can use to copy from the temp table to the final table.

        """

        if len(data) == 0:
            return

        if nocommit and ( pgdb is None ):
            raise ValueError( "nocommit requires pgdb" )

        if isinstance( data, list ) and isinstance( data[0], dict ):
            columns = list( data[0].keys() )
            if not all( list( d.keys() ) == columns for d in data ):
                raise ValueError( "Every dictionary in the list must have the same keys." )
            # Alas, psycopg's copy seems to index the thing it's passed,
            #   so we can't just pass it d.values()
            values = [ [ cls.tablemeta[k].py_to_pg(v) for k, v in d.items() ] for d in data ]
        elif isinstance( data, dict ):
            columns = list( data.keys() )
            values = [ [ cls.tablemeta[c].py_to_pg(data[c][i]) for c in columns ]
                       for i in range( len(data[columns[0]]) ) ]
        elif isinstance( data, list ) and isinstance( data[0], cls ):
            # This isn't entirely satisfying.  But, we're going
            #   to assume that things that are None because they
            #   want to use database defaults are going to be
            #   the same in every object.
            sd0 = data[0]._get_format_values()
            columns = list( sd0.keys() )
            values = [ [ cls.tablemeta[c].py_to_pg( getattr(d, c, None) ) for c in columns ] for d in data ]
        else:
            raise TypeError( f"data must be something other than a {cls.__name__}" )

        insertsql = sql.SQL(",").join( [ sql.Identifier(c) for c in columns if cls.tablemeta[c].insertable ] )
        updatecols = [ c for c in columns if cls.tablemeta[c].updatable ]

        with PGDB( pgdb ) as con:
            con.execute( "DROP TABLE IF EXISTS temp_bulk_upsert" )
            cols = sql.SQL(",").join( sql.Identifier(c) for c in columns )
            con.execute( sql.SQL( "CREATE TEMP TABLE temp_bulk_upsert AS SELECT {cols} FROM {tab} WITH NO DATA" )
                         .format( tab=cls.table_identifier, cols=cols ) )
            with con.cursor.copy( sql.SQL( "COPY temp_bulk_upsert({cols}) FROM STDIN" ).format( cols=cols ) ) as copier:
                for v in values:
                    copier.write_row( v )

            if not assume_no_conflict:
                pknames = sql.SQL(",").join( sql.Identifier(k) for k in cls._pk )
                if not upsert:
                    conflict = sql.SQL( "ON CONFLICT ({pks}) DO NOTHING" ).format( pks=pknames )
                else:
                    if len(updatecols) == 0:
                        conflict = sql.SQL( "ON CONFLICT ({pks}) DO NOTHING" ).format( pks=pknames )
                    else:
                        conflict = sql.SQL( "ON CONFLICT ({pks}) DO UPDATE SET {mess}"
                                           ).format( pks=pknames,
                                                     mess=sql.SQL(",").join( sql.SQL( "{c}=EXCLUDED.{c}" )
                                                                             .format( c=sql.Identifier(c) )
                                                                             for c in updatecols ) )
            else:
                conflict = sql.SQL( "" )

            q = sql.SQL( "INSERT INTO {tab}({cols}) OVERRIDING SYSTEM VALUE "
                         "SELECT {cols} FROM temp_bulk_upsert {conflict}"
                        ).format( tab=cls.table_identifier, conflict=conflict, cols=insertsql )

            if nocommit:
                return q
            else:
                con.execute( q )
                ninserted = con.cursor.rowcount
                con.execute( "DROP TABLE temp_bulk_upsert" )
                con.commit()
                return ninserted


# ======================================================================
# A Postgres migration manager
#
# Must run PGDB.set_connection_info before running this, either explicitly, or
#   by instantiating an object.
#
# Creates a table _migrations_applied in the given database.  Reads
#   all *.sql files sorted in utf-8 code point order (NFC).  Compares
#   a md5sum of those files to what's already in the _migrations_applied
#   table.  If the checksums don't match, or if there's something
#   in between files for which there's an existing entry, raise an
#   exception.  Then, apply the migrations in order, adding entries
#   to the _migrations_applied table.
#
# Migration files are SQL that could run e.g. with psql -f
#
# Originally written by rknop for FASTDB and/or Roman SNPIT, both of
#   which were under BSD-like licenses.

def apply_migrations( direc=None ):
    if direc is None:
        raise ValueError( "Must give a direc" )

    direc = pathlib.Path( direc )
    if not direc.is_dir():
        raise RuntimeError( f"{str(direc)} is not a directory" )

    loglevel = rkLogger.getEffectiveLevel()
    try:
        # Make this not verbose
        rkLogger.set_level( logging.INFO )

        sqlfiles = [ f for f in direc.iterdir() if f.name[-4:] == '.sql' ]
        sqlfiles.sort( key=lambda s: unicodedata.normalize( "NFC", s.name ) )
        knownfiles = set( s.name for s in sqlfiles )

        with PGDB() as pgdb:
            try:
                rows, _cols = pgdb.execute( "SELECT filename,md5sum,applied_time "
                                            "FROM _migrations_applied "
                                            "ORDER BY filename" )
                applied = [ row[0] for row in rows ]
                md5sums = [ row[1] for row in rows ]
                when = [ row[2] for row in rows ]
            except psycopg.errors.UndefinedTable:
                pgdb.rollback()
                pgdb.execute_nofetch( "CREATE TABLE _migrations_applied( "
                                      "  filename text,"
                                      "  applied_time timestamp with time zone DEFAULT NOW(),"
                                      "  md5sum UUID"
                                      ")" )
                pgdb.commit()
                applied = []
                md5sums = []
                when = []

            if not set( applied ).issubset( knownfiles ):
                raise RuntimeError( f"The following files have been applied but don't exist: "
                                    f"{set(applied)-knownfiles}" )

            strio = io.StringIO()
            strio.write( "Previously applied:\n" )
            for a, w in zip( applied, when ):
                strio.write( f"   {a:48s}  ({w})\n" )
            rkLogger.info( strio.getvalue() )

            for i, a in enumerate( applied ):
                if sqlfiles[i].name != a:
                    raise ValueError( f"Mismatch between applied and files at file {sqlfiles[i].name}, "
                                      f"applied logged {a}" )
                filemd5 = hashlib.md5()
                with open( sqlfiles[i], "rb" ) as ifp:
                    filemd5.update( ifp.read() )
                if uuid.UUID( filemd5.hexdigest() ) != md5sums[i]:
                    raise ValueError( f"Contents of migration file {a} md5sum does not match "
                                      f"what was previously applied" )

            for i in range( len(applied), len(sqlfiles) ):
                rkLogger.info( f"Applying {sqlfiles[i]}..." )
                rval = subprocess.run( [ "psql",
                                         "-h", pgdb.params['host'],
                                         "-p", str(pgdb.params['port']),
                                         "-U", pgdb.params['user'],
                                         "-v", "ON_ERROR_STOP=on",
                                         "-f", sqlfiles[i],
                                         "--single-transaction", "-b",
                                         pgdb.params['dbname'] ],
                                       env={ **os.environ, 'PGPASSWORD': pgdb.params['password'] },
                                       capture_output=True )
                if rval.returncode != 0:
                    rkLogger.error( f"Error processing {sqlfiles[i]}:\n{rval.stderr.decode('utf-8')}" )
                    raise RuntimeError( "SQL error" )
                filemd5 = hashlib.md5()
                with open( sqlfiles[i], "rb" ) as ifp:
                    filemd5.update( ifp.read() )
                md5sum = filemd5.hexdigest()
                pgdb.execute_nofetch( sql.SQL( "INSERT INTO _migrations_applied(filename,md5sum) "
                                               "VALUES({fn},{md5})" )
                                      .format( fn=sqlfiles[i].name, md5=md5sum ) )
                pgdb.commit()

    finally:
        rkLogger.set_level( loglevel )
