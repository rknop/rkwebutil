import re
import time
import datetime
import dateutil
import random
import pytz
import uuid
import collections.abc

import numpy


# ======================================================================

class ErrorMsg( Exception ):
    def __init__( self, text="error" ):
        self.text = text


# ======================================================================

class classproperty:
    def __init__( self, func ):
        self.fget = func

    def __get__( self, instance, owner=None ):
        return self.fget( owner )


class cached_classproperty:
    def __init__( self, func ):
        self.fget = func
        self.cache = {}

    def __get__( self, instance, owner=None ):
        if owner is None:
            owner = type(instance)
        if owner not in self.cache:
            self.cache[ owner ] = self.fget( owner )
        return self.cache[ owner ]


# ======================================================================

def isseq(x):
    return ( ( isinstance(x, collections.abc.Sequence) and
               ( not isinstance(x, (str, bytes, bytearray)) ) )
             or
             ( isinstance(x, numpy.ndarray) and x.ndim > 0 )
            )


# ======================================================================

def sanitizeFilename( filename ):
    fname = re.sub( r'[^A-Za-z0-9\.\-_]', '_', filename )
    fname = re.sub( r'[^A-Za-z0-9\.\-_]', r'_', filename )
    if len(fname) == 0:
        fname = "empty_filename"
    return fname


# ======================================================================

def sanitizeHTML(text, oneline = False):
    tagfinder = re.compile(r"^\<(\S+)\>$")
    ampfinder = re.compile(r"\&([^;\s]*\s)")
    ampendfinder = re.compile(r"\&([^;\s]*)$")
    ltfinder = re.compile(r"<((?!a\s*href)[^>]*\s)")
    ltendfinder = re.compile(r"<([^>]*)$")
    gtfinder = re.compile(r"((?<!\<a)\s[^<]*)>")
    gtstartfinder = re.compile(r"^([<]*)>")

    def tagfilter(text):
        tagfinder = re.compile(r"^\<(\S+)\>$")
        # linkfinder = re.compile(r"^\s*a\s+\"[^\"]+\"\s*")     # I think this didn't work
        linkfinder = re.compile(r"^\s*a\s+href\s*=\s*\"[^\"]+\"\s*((target|style)\s*=\s*\"[^\"]*\"\s*)*")
        imgfinder = re.compile(r"^\s*img\s+((src|style|width|height|alt)\s*=\s*\"[^\"]*\"\s*)*$")
        match = tagfinder.match(text)
        if match is None:
            return None
        contents = match.group(1)
        if linkfinder.match(contents) is not None:
            return text
        if imgfinder.match(contents) is not None:
            return text
        if ( (contents.lower() == "i") or (contents.lower() == "b") or (contents.lower() == "tt") ):
            return text
        elif ( (contents.lower() == "/i") or (contents.lower() == "/b") or
               (contents.lower() == "/tt") or (contents.lower() == "/a") ):
            return text
        elif contents.lower() == "sup":
            return "<span class=\"sup\">"
        elif contents.lower() == "/sup":
            return "</span>"
        elif contents.lower() == "sub":
            return "<span class=\"sub\">"
        elif contents.lower() == "/sub":
            return "</span>"
        else:
            return "&lt;{}&rt;".format(contents)

    # sys.stderr.write("text is \"{}\"\n".format(text.encode('utf-8')))
    newtext = tagfinder.sub(tagfilter, text)
    # sys.stderr.write("after tagfinder, text is \"{}\"\n".format(newtext.encode('utf-8')))
    newtext = ampfinder.sub(r"&amp;\g<1>", newtext, count=0)
    # sys.stderr.write("after ampfinder, text is \"{}\"\n".format(newtext.encode('utf-8')))
    newtext = ampendfinder.sub(r"&amp;\g<1>", newtext, count=0)
    # sys.stderr.write("after ampendfinder, text is \"{}\"\n".format(newtext.encode('utf-8')))
    newtext = ltfinder.sub(r"&lt;\g<1>", newtext, count=0)
    # sys.stderr.write("after ltfinder, text is \"{}\"\n".format(newtext.encode('utf-8')))
    newtext = ltendfinder.sub(r"&lt;\g<1>", newtext, count=0)
    # sys.stderr.write("after ltendfinder, text is \"{}\"\n".format(newtext.encode('utf-8')))
    newtext = gtfinder.sub(r"\g<1>&gt;", newtext, count=0)
    # sys.stderr.write("after gtfinder, text is \"{}\"\n".format(newtext.encode('utf-8')))
    newtext = gtstartfinder.sub(r"\g<1>&gt;", newtext, count=0)
    # sys.stderr.write("after gtendfinder, text is \"{}\"\n".format(newtext.encode('utf-8')))

    if oneline:
        pass   # I hope I don't regret this
    else:
        newtext = re.sub(r"^(?!\s*<p>)", "<p>", newtext, count=0)
        # sys.stderr.write("after beginning <p>, text is \"{}\"\n".format(newtext.encode('utf-8')))
        newtext = re.sub(r"([^\n])$", r"\g<1>\n", newtext, count=0)
        # sys.stderr.write("after ending newline, text is \"{}\"\n".format(newtext.encode('utf-8')))
        newtext = re.sub(r"\s*\n", "</p>\n", newtext, count=0)
        newtext = re.sub(r"</p></p>", "</p>", newtext, count=0)
        # sys.stderr.write("after line-end </p>, text is \"{}\"\n".format(newtext.encode('utf-8')))
        newtext = re.sub(r"\n(?!\s*<p>)([^\n]*</p>)", r"\n<p>\g<1>", newtext, count=0)
        # sys.stderr.write("after line-start <p>, text is \"{}\"\n".format(newtext.encode('utf-8')))
        newtext = re.sub(r"^\s*<p></p>\s*$", "", newtext, count=0)
        # sys.stderr.write("after <p></p>, text is \"{}\"\n".format(newtext.encode('utf-8')))
        newtext = re.sub(r"\n", r"\n\n", newtext, count=0)

    return newtext


# ======================================================================

def intOrZero( val ):
    try:
        return int( val )
    except ValueError:
        return 0


def intOrError( val, description ):
    try:
        return int( val )
    except ValueError:
        raise ErrorMsg( "Error, {} needs to be an integer, got \"{}\"".format( description, val ) )


# ======================================================================

def asUUID( val, canbenone=True ):
    if val is None:
        if canbenone:
            return None
        else:
            return NULLUUID
    if isinstance( val, uuid.UUID ):
        return val
    else:
        return uuid.UUID( val )


NULLUUID = uuid.UUID( '00000000-0000-0000-0000-000000000000' )


# ======================================================================

def asDateTime( string, defaultutc=False ):
    try:
        if string is None:
            return None
        if isinstance( string, datetime.datetime ):
            return string
        dateval = dateutil.parser.parse( string )

        if defaultutc and ( dateval.tzinfo is None ):
            dateval = pytz.utc.localize( dateval )

        return dateval
    except Exception:
        raise ErrorMsg( f'Error, {string} is not a valid date and time.' )


# ======================================================================
# Origially written for SeeChange
#     https://github.com/c3-time-domain/SeeChange/
# under the LBL BSD variant license.

_rkwebutil_retry_with_sleep_logger = None


def retry_with_sleep( func, sleepmin=0.1, sleept=0.5, sleepfac=2, sleepfuzz=0.1, sleepmax=32,
                      failmessage="to do the thing", exception_on_fail=True, retval_on_fail=None, randseed=None,
                      check_result=None, return_attr=None, good_returns=None, bad_returns=None,
                      badreturn_handler=None, accept_exceptions=Exception, logger=None, set_default_logger=True ):
    global _rkwebutil_retry_with_sleep_logger

    if logger is None:
        if _rkwebutil_retry_with_sleep_logger is None:
            from rkwebutil.rklogger import rkLogger
            _rkwebutil_retry_with_sleep_logger = rkLogger
        logger = _rkwebutil_retry_with_sleep_logger
    elif set_default_logger:
        _rkwebutil_retry_with_sleep_logger = logger

    if not ( ( isinstance(accept_exceptions, type) and issubclass(accept_exceptions, Exception) ) or
             ( isinstance(accept_exceptions, tuple) and
               all( isinstance(i, type) and issubclass(i, Exception) for i in accept_exceptions ) )
            ):
        raise TypeError( "accept_exceptions must be a subclass of Exception, or a tuple of same" )

    failedatleastonce = False
    succeeded = False
    done = False
    t0 = time.monotonic()
    tries = 0
    while not done:
        try:
            tries += 1
            result = func()

            if check_result is not None:
                if not check_result( result ):
                    raise ValueError( "Unacceptable result.")

            if ( good_returns is not None ) or ( bad_returns is not None ):
                retval = result if return_attr is None else getattr( result, return_attr )
                try:
                    sretval = str(retval)
                except Exception:
                    sretval = ""
                if good_returns is not None:
                    if retval in good_returns:
                        done = True
                        succeeded = True
                    else:
                        if badreturn_handler is not None:
                            badreturn_handler( retval )
                        desc = f'"{sretval}", which' if len(sretval) > 0 else 'that'
                        raise ValueError( f"Got return {desc} is not good" )
                elif retval in bad_returns:
                    if badreturn_handler is not None:
                        badreturn_handler( retval )
                    raise ValueError( f"Got bad return {sretval}" )

            else:
                done = True
                succeeded = True

            t1 = time.monotonic()

        except accept_exceptions as ex:
            t1 = time.monotonic()
            failedatleastonce = True
            if sleept > sleepmax:
                rkLogger.error( f"Repeated failures {failmessage} after {t1-t0:.2f}s and {tries} tries, giving up.  "
                                f"Last exception: {ex}" )
                done = True
            else:
                actualsleept = max( sleepmin, random.normal( sleept, sleepfuzz * sleept) )
                rkLogger.warning( f"Failed {failmessage} after {tries} tries, "
                                  f"will sleep {actualsleept:.2f}s (nominally {sleept:.2f}s) and try again.  "
                                  f"Exception: {ex}" )
                time.sleep( actualsleept )
                sleept *= sleepfac

    if succeeded:
        if failedatleastonce:
            rkLogger.info( f"Succeeded {failmessage} after {t1-t0:.2f}s and {tries} tries." )
        return result

    else:
        if exception_on_fail:
            raise RuntimeError( f"Failed {failmessage} after {t1-t0:.2f}s and {tries} tries." )
        else:
            return retval_on_fail
