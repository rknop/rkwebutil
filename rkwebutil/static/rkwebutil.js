/**
 * This file is part of rkwebutil
 *
 * rkwebutil is Copyright 2023-2026 by Robert Knop
 *
 * rkwebutil is free software under the BSD 3-clause license (see LICENSE)
 */

var rkWebUtil = {}

rkWebUtil.ordinal = 0;

// **********************************************************************
// **********************************************************************
// **********************************************************************
// Utility functions

rkWebUtil.wipeDiv = function( div )
{
    if ( div != null )
        while ( div.firstChild )
            div.removeChild( div.firstChild );
}

// **********************************************************************

rkWebUtil._elemaker_default_props = { id: null,
                                      text: null,
                                      dblclick: null,
                                      click: null,
                                      change:null,
                                      classes: [],
                                      style: {},
                                      attributes: {},
                                      svg: false
                                    };

rkWebUtil.elemaker = function( elemtype, parent, inprops={} )
{
    let props = {};
    if ( typeof inprops === 'string' ) {
        props = structuredClone( rkWebUtil._elemaker_default_props );
        props.text = inprops;
    } else {
        rkWebUtil.paramParser( rkWebUtil._elemaker_default_props, inprops, props,
                               { "alert_prefix": "Unknown parameters passed to elemaker: " } );
    }

    let elem = null;

    // Special case handling for elemtype "text".  For SVG, it's a regular element,
    //   but for HTML we just make a text node instead of an element.
    if ( ( elemtype == "text" ) && ( ! props.svg ) ) {
        let badprops = [];
        for ( let field of Object.keys(props) ) {
            if ( (field == "text") || (field == "svg") ||
                 ( ( (field == "attributes") || (field == "style") )
                     && (Object.keys(props[field]).length == 0) ) ||
                 ( (field == "classes") && (props.classes.length == 0) )
               ) {
                continue;
            }
            else if ( props[field] != null ) {
                badprops.push( field );
            }
        }
        if ( badprops.length > 0 )
            throw new Error( "Can't set anything other than text for text nodes; " +
                             "you set " + badprops.toString() + ".  Use a span." );
        if ( props.text == null )
            throw new Error( "Must pass text in inprops to make a text node." );

        elem = document.createTextNode( props.text );
        if ( parent != null ) parent.appendChild( elem );
        return elem;
    }

    if ( props.svg || ( elemtype == "svg" ) ) {
        elem = document.createElementNS( "http://www.w3.org/2000/svg", elemtype );
        if ( elemtype == "svg" ) elem.setAttributeNS( "http://www.w3.org/2000/xmlns/", "xmlns",
                                                      "http://www.w3.org/2000/svg" );
    }
    else {
        elem = document.createElement( elemtype );
    }

    if ( parent != null) parent.appendChild( elem );
    if ( props.id != null ) elem.setAttribute( 'id', props.id );
    if ( props.text != null ) elem.appendChild( document.createTextNode( props.text ) );

    for ( let eventname of [ "click", "dblclick", "change" ] ) {
        if ( props[eventname] != null )
            elem.addEventListener( eventname, props[eventname] );
    }

    for ( let attr of Object.keys(props.attributes) ) {
        elem.setAttribute( attr, props.attributes[attr] );
    }
    for ( let classname of props.classes ) {
        elem.classList.add( classname )
    }
    for ( let sty of Object.keys(props.style) ) {
        elem.style[sty] = props.style[sty];
    }

    return elem;
}

// **********************************************************************

rkWebUtil.button = function( parent, title, callback, classes=null, attributes=null )
{
    var button = document.createElement( "input" );
    button.setAttribute( "type", "button" );
    button.setAttribute( "value", title );
    if ( attributes != null ) {
        for ( let attr of Object.keys(attributes) ) {
            button.setAttribute( attr, attributes[attr] );
        }
    }
    if ( classes != null ) {
        for ( let classname of classes ) {
            button.classList.add( classname );
        }
    }
    if ( callback != null ) button.addEventListener( "click", callback );
    if ( parent != null ) parent.appendChild( button );
    return button;
}

rkWebUtil.text = function( parent, text )
{
    return rkWebUtil.elemaker( "text", parent, { "text": text } );
}

rkWebUtil.checkbox = function( parent=null, inprops={}, returnlabel=false )
{
    let props = {};
    if ( typeof inprops === 'string' ) {
        rkWebUtil.paramParser( rkWebUtil._elemaker_default_props, {}, props );
        props.text = inprops;
    } else {
        rkWebUtil.paramParser( rkWebUtil._elemaker_default_props, inprops, props,
                               { "alert_prefix": "Unknown parameters passed to rkWebUtil.checkbox" } );
    }
    props.attributes.type = "checkbox";

    if ( props.text != null ) {
        let text = props.text;
        props.text = null;
        if ( props.id == null ) {
            props.id = "_rkwebutil_widget_" + rkWebUtil.ordinal;
            rkWebUtil.ordinal += 1;
        }
        let checkbox = rkWebUtil.elemaker( "input", parent, props );
        props.attributes['for'] = props.id;
        props.id = null;
        props.text = text;
        delete props.attributes.type;
        if ( props.attributes.hasOwnProperty("checked" ) ) delete props.attributes.checked;
        let label = rkWebUtil.elemaker( "label", parent, props );
        if ( returnlabel )
            return [ checkbox, label ];
        else
            return checkbox;
    }
    else {
        return rkWebUtil.elemaker( "input", parent, props );
    }
}

rkWebUtil.select = function( parent=null, options=[], selected=null, change=null, optiontext={} )
{
    let select = rkWebUtil.elemaker( "select", parent );
    if ( change != null ) select.addEventListener( "change", change );
    let first = true;
    let firstoption = null;
    let haveselected = false;
    for ( let optval of options ) {
        let text = optiontext.hasOwnProperty(optval) ? optiontext[optval] : optval;
        let option = rkWebUtil.elemaker( 'option', select, { "text": text, "attributes": { "value": optval } } );
        if ( first ) {
            firstoption = option;
            first = false;
        }
        if ( selected == optval ) {
            option.setAttribute( 'selected', 1 );
            haveselected = true;
        }
    }
    if ( ! haveselected ) {
        firstoption.setAttribute( 'selected', 1 );
    }
    return select;
}

// **********************************************************************
// items is a list of names; put in "-" for a HR.
// callbacks is a dict of functions that map names to callback functions.
// classes is a list of css classes for the div

rkWebUtil.popupMenu = function( items, callbacks, classes, title=null, titleclasses=[], hrclasses=[] ) {
    var menu = rkWebUtil.elemaker( "div", document.body, { "classes": classes } );
    if ( title != null ) {
        rkWebUtil.elemaker( "div", menu, { "text": title, "classes": titleclasses } );
    }
    for ( let item of items ) {
        if ( item == "-" ) {
            rkWebUtil.elemaker( "hr", menu, { "classes": hrclasses } );
        }
        else {
            if ( callbacks.hasOwnProperty( item ) ) {
                rkWebUtil.button( menu, item,
                                  function( e ) {
                                      callbacks[item]( e );
                                      menu.style.visibility = "hidden";
                                      e.stopPropagation();
                                  } );
            } else {
                rkWebUtil.button( menu, item,
                                  function( e ) {
                                      menu.style.visibility = "hidden";
                                      e.stopPropagation();
                                  } );
            }
        }
    }
    menu.addEventListener( "mouseleave", function() { menu.style.visibility = "hidden"; } );

    return menu;
}


// **********************************************************************
// A utility for finding the actual background color
// Sadly, I think this is browser dependent

rkWebUtil.backgroundColor = function( elem ) {
    const rgba_re = /rgba\( *[0-9]+ *, *[0-9]+ *, *[0-9]+ *, *([0-9]+) *\)/
    var bgcolor = null;
    while ( elem && ( bgcolor == null ) ) {
        let elembgcolor = window.getComputedStyle( elem ).backgroundColor;
        if ( elembgcolor == "transparent" ) {
            elem = elem.parentElement;
        }
        else {
            let mat = rgba_re.exec( elembgcolor )
            if ( ( mat != null ) && ( parseFloat(mat[1]) == 0 ) ) {
                elem = elem.parentElement;
            }
            else {
                bgcolor = elembgcolor;
            }
        }
    }
    if ( bgcolor == null ) {
        // What should we do?
        bgcolor = "rgb(255, 255, 255)";
    }
    return bgcolor;
}

// **********************************************************************

rkWebUtil.listener = class
{
    constructor() {
        this._listener_callbacks = {};
        // Did you know... Javascript doesn't have integers.  So ordinal is going to be a double.
        // That's... ridiculous.  Javascript should be named Ridiculousscript.  Well, we'll never
        //   have more than 2⁵³-1 listeners, so it's safe, but still, the principle of the thing.
        //   (I mean, we'll never have more than 2¹⁵-1 listeners, so we should be able to use
        //   a 16-bit integer here, but oh well.)  (I mean, I guess if I was really good, then
        //   I'd put in a range checker where ordinal is used, and then all the Rust people will
        //   tell me that Rust would just have done it, but, the worst that happens is that
        //   listeners fail to get added because the tag exists and somebody's webap UI breaks.
        //   It will only happen if somebody deliberately writes Javascript code to overload it,
        //   because no reasonable use is going to have thousands of listeners added or
        //   re-added.)
        this._listener_ordinal = 0;
    }

    _addsignal( signal, exists_ok=false ) {
        if ( this._listener_callbacks.hasOwnProperty( signal ) ) {
            if ( ! exists_ok ) {
                throw new Error( "Signal " + signal + " already exists." );
            }
        } else {
            this._listener_callbacks[ signal ] = {};
        }
    }

    _removesignal( signal, missing_ok=true ) {
        if ( this._listener_callbacks.hasOwnProperty( signal ) ) {
            delete this._listener_callbacks[ signal ];
        }
        else if ( ! missing_ok ) {
            throw Error( "Signal " + signal + " doesn't exist." );
        }
    }

    listen( signal, callback, tag=null, exists_ok=false )
    {
        if ( ! this._listener_callbacks.hasOwnProperty( signal ) ) {
            throw new Error( "Unknown signal: " + signal );
        }
        if ( tag == null ) {
            tag = '_listener_tag_' + String( this._listener_ordinal );
            this._listener_ordinal += 1;
        }
        if ( this._listener_callbacks[ signal ].hasOwnProperty( tag ) ) {
            if ( exists_ok ) {
                console.warn( "Warning: listener already exists for signal " + signal + " tag " + tag +
                              "; not adding the new callback." );
            }
            else {
                throw new Error( "Listener with tag " + tag + " added to signal " + signal + " more than once." );
            }
        }
        else {
            this._listener_callbacks[ signal ][ tag ] = callback;
        }
        return tag;
    }

    remove_listener( signal, tag, missing_ok=true )
    {
        if ( this._listener_callbacks.hasOwnProperty( signal ) ) {
            delete this._listener_callbacks[ signal ][ tag ];
        }
        else {
            if ( ! mising_ok ) {
                throw new Error( "Unknown signal: " + signal );
            }
        }
    }

    emit_signal( signal, info={} ) {
        if ( ! this._listener_callbacks.hasOwnProperty( signal ) ) {
            throw new Error( "Unknown signal: " + signal );
        }
        for ( let tag in this._listener_callbacks[ signal ] ) {
            this._listener_callbacks[ signal ][ tag ]( signal, info );
        }
    }
}


// **********************************************************************
// A class that wraps a div element that resets to configurable
//    boilerplate when reset.
//
// In inprops, pass a bool in 'empty' (default false), that, if true,
//    means the div should start empty, and be empty when reset
//    is called.  In this case, anything you pass in body, text,
//    or textclasses is ignored.
// Pass 'body' in inprops as a document element that should go into
//    the element upon creation and when reset() is called.
// If nothing is passed in 'body', then you can pass a string
//    in the 'text' element of inprops that will be put in a p.
//    If there is anything in 'textclasses', then those CSS classes
//    are used for the p that holds the text.
//
// Everything else in inprops is passed along to rkWebUtil.ekelemaker
//    when the div is made.

rkWebUtil.EmptiableDiv = class
{
    constructor( elemtype="div", parent=null, inprops={} )
    {
        let default_props = structuredClone( rkWebUtil._elemaker_default_props );
        Object.assign( default_props, { 'empty': false,
                                        'body': null,
                                        'text': "(Nothing loaded)",
                                        'textclasses': []
                                      } );
        let props = {};
        rkWebUtil.paramParser( default_props, inprops, props )

        this.defaultbody = props.empty ? null : props.body;

        if ( ( ! props.empty ) && ( this.defaultbody == null ) ) {
            this.defaultbody = rkWebUtil.elemaker( "p", null, { "text": props.text,
                                                                "classes": props.textclasses } );
        }
        this.textclasses = props.textclasses;
        delete props.empty;
        delete props.body;
        delete props.text;
        delete props.textclasses;

        this.div = rkWebUtil.elemaker( elemtype, parent, props );
        this.reset();
    }

    reset( inprops={} ) {
        let default_props = { 'empty': false,
                              'body': null,
                              'text': null,
                              'classes': null,
                              'textclasses': this.textclasses
                            };
        let props = {};
        rkWebUtil.paramParser( default_props, inprops, props );
        props.classes = ( props.classes === null ) ? props.textclasses : props.classes;

        rkWebUtil.wipeDiv( this.div );
        if ( ! props.empty ) {
            if ( props.body !== null ) {
                this.div.appendChild( props.body );
            }
            else if ( props.text != null ) {
                rkWebUtil.elemaker( "p", this.div, { "text": props.text, "classes": props.classes } );
            }
            else if ( this.defaultbody !== null ) {
                this.div.appendChild( this.defaultbody );
            }
        }
    }
}


// **********************************************************************

rkWebUtil.floatToString = function( f, inparams={} )
{
    let default_params = { 'digits': 4,
                           'fixedprecision': null,
                           'expprecision': null,
                           'nullok': false };
    let params = {};
    rkWebUtil.paramParser( default_params, inparams, params );
    let decimals = params['digits'];
    let fixedprecision = params['fixedprecision'];
    let expprecision = params['expprecision'] === null ? decimals : params['expprecision'];
    let nullok = params['nullok'];

    if ( ( f === null ) || ( f === undefined ) ) {
        if ( nullok ) {
            return null;
        }
        else {
            throw new Error( "Can't floatToString a null or undefined value." );
        }
    }
    decimals = Math.round( decimals );

    // Save us from log errors
    if ( f == 0 ) return f.toFixed( fixedprecision === null ? 1 : params['fixedprecision'] );

    let absf = Math.abs( f );
    let forder = Math.log10( Math.abs( absf ) );
    if ( forder >= 0 ) {
        if ( Math.ceil( forder ) >= decimals ) {
            return f.toExponential( expprecision );
        }
        else {
            if ( fixedprecision === null ) {
                return f.toFixed( decimals - Math.ceil( forder ) );
            } else {
                return f.toFixed( fixedprecision );
            }
        }
    }
    else {
        if ( fixedprecision === null ) {
            if ( Math.floor( forder ) <= decimals ) {
                return f.toExponential( expprecision )
            }
            else {
                // ...do I want forder-1 here?
                return f.toFixed( decimals + Math.floor( forder ) );
            }
        }
        else {
            if ( Math.floor( forder ) <= -fixedprecision ) {
                return f.toExponential( expprecision );
            }
            else {
                // ...again, do I want forder-1?
                return f.toFixed( fixedprecision - Math.floor( forder ) );
            }
        }
    }
}


// **********************************************************************
// Useful for validating number inputs

rkWebUtil.parseIntInRange = function( val, min=null, max=null, def=null )
{
    if ( ( min != null ) && ( max != null ) && ( min > max ) ) {
        throw "min (" + min + ") > max (" + max + ")";
    }
    let parsed = parseInt( val );
    if ( isNaN(parsed) ) {
        if ( def != null ) {
            return def;
        }
        throw "Can't parse " + val + " to an integer.";
    }
    else {
        if ( ( min != null ) && ( parsed < min ) ) parsed = min;
        if ( ( max != null ) && ( parsed > max ) ) parsed = max;
    }
    return parsed;
}


// **********************************************************************

rkWebUtil.fixDateString = function( datestr, assume_utc=true, no_alert=false )
{
    // Take some standard not-quite ISO datestrings and make it fully anal, not even
    //   using Z (which I think is standard) because OMG Apple, and in this specific
    //   case Safari, is the worst thing ever to have happened to the web, except
    //   maybe for IE.
    const dateparse = new RegExp( String.raw`^\s*(?<y>\d{1,4})-(?<m>\d{1,2})-(?<d>\d{1,2})` +
                                  String.raw`(?<t>\s*[T\s]\s*` +
                                  String.raw`(?<h>\d{1,2})(?<hasn>:(?<n>\d{1,2}))?` +
                                  String.raw`(?<hass>:(?<s>\d{1,2}(\.\d*)?))?)?` +
                                  String.raw`\s*(?<tz>UTC|Z|(?<pm>[+\-])((?<tzh>\d{1,2}):?(?<tzm>\d{1,2})?))?\s*$` );
    // (...and now I have two problems...)
    let t = dateparse.exec( datestr );
    if ( t == null ) {
        if ( ! no_alert ) {
            window.alert( "Error parsing date " + datestr + "; must be \"yyyy-mm-dd\" or \"yyyy-mm-dd hh:mm:ss\" " +
                          "or \"yyyy-mm-ddThh:mm:ss\" with, optionally, one of \"UTC\", \"Z\", or \"+00:00\" " +
                          "at the end, where + could be - and 00:00 can be any hh:mm timezone offset." );
        }
        return "";
    }
    let tzmess = t.groups.tz;
    let tz = assume_utc ? '+00:00' : '';
    if ( ( tzmess == 'UTC' ) || ( tzmess == 'Z' ) ) {
        tz = '+00:00'
    }
    else if ( tzmess != null ) {
        tz = ( t.groups.pm + t.groups.tzh.toString().padStart(2, '0') + ":" +
               ( t.groups.tzm == null ? "00" : t.groups.tzm.toString().padStart(2, '0') ) );
    }
    let fixeddatestr = ( t.groups.y.toString().padStart(4, '0') + '-' +
                         t.groups.m.toString().padStart(2, '0') + '-' +
                         t.groups.d.toString().padStart(2, '0') + 'T' +
                         ( t.groups.t == null ? "00:00:00" :
                           ( t.groups.h.toString().padStart(2, '0') + ':' +
                             ( t.groups.hasn == null ? "00" : t.groups.n.toString().padStart(2, '0') ) + ':' +
                             ( t.groups.hass == null ? "00" : t.groups.s.toString().padStart(2, '0') )
                           )
                         )
                         + tz );
    return fixeddatestr;
}


rkWebUtil.dateToInstant = function( datestr, no_alert=false )
{
    // Alas, Javascript doesn't have something built-in that works like
    //   python-dateutil, and I don't want to start importing packages.
    //   So, do some pre parsing.
    // BUT.  OMG, Temporal.Instant is way better than javascript Date.  It has heard of timezones.
    //   It looks like it always just uses UTC internally.  And,  if you don't give
    //   it a timezone, asString() puts it in UTC (with a Z).
    // OMG NOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOO!!!!!!!!!!!!!!!!!!!!!!!!!!!
    //   Safari doesn't support Temporal yet.  STUPID APPLE I HATE YOU AND THE YAK YOU RODE IN ON.
    if ( datestr instanceof Temporal.Instant ) {
        return datestr;
    }
    else if ( datestr instanceof Date ) {
        return date.toTemporalInstant();
    }
    else if ( ( typeof datestr == "string" ) || ( datestr instanceof String ) ) {
        return Temporal.Instant.from( rkWebUtil.fixDateString( datestr, true, no_alert ) );
    }
    else {
        window.alert( "Unknown type " + typeof datestr + ", cannot convert to Temporal.Instant." )
    }
}


rkWebUtil.dateToDate = function( datestr, no_alert=false )
{
    if ( datestr instanceof Date ) {
        return datestr;
    }
    else if ( ( typeof datestr == "string" ) || ( datestr instanceof String ) ) {
        return new Date( Date.parse( rkWebUtil.fixDateString( datestr, true, no_alert ) ) );
    }
    else if ( datestr instanceof Temporal.Instant ) {
        return new Date( datestr.epochMilliseconds );
    }
    else {
        window.alert( "Unknown type " + typeof datestr + ", cannot convert to Date." );
    }
}


// **********************************************************************
// If I ever get a date that doesn't start "2020-07-15 07:42:00" (with
// any old character in place of the space), I'm in trouble.  Alas,
// I haven't found a reliable library routine to do this, because
// Javascript insists on dates being local.

rkWebUtil.parseStandardDateString = function( datestring )
{
    console.log( "WARNING: rkWebUtil.parseStandardDateString is deprecated. " +
                 "Use dateFormat, dateToDate, or dateToInstant" );
    return rkWebUtil.dateToDate( datestring );
}

// **********************************************************************
// It returns a Date object, which is in the *local* time zone
// (always... because JavaScript irritatingly seems to assume you'd
// never want to do anything else), but if you later do something like
// .getUTCHours() or call my MJD function, it should do the right thing.

rkWebUtil.parseDateAsUTC = function( datestring )
{
    console.log( "WARNING: rkWebUtil.parseDateAsUTC is deprecated. " +
                 "Use dateFormat, dateToDate, or dateToInstant.  (Rage against Safari and " +
                 "iOS for not supporting Temporal.Instant yet.)" );
    return rkWebUtil.dateToDate( datestring );
}

// **********************************************************************
// This always returns UTC time.  I no longer have a way to directly
//    render local time.  Eventually when I can assume Temporal is everywhere,
//    I might add that back.

rkWebUtil.dateFormat = function(date, space_not_t=false, strip_z=false, no_alert=false )
{
    // ...make this the implementation once Temporal.Instant is supported on Safari and iOS
    // date = rkWebUtil.dateToInstant( date );
    //
    // let datestr = date.toString();
    // if ( space_not_t ) datestr = datestr.replace( 'T', ' ' );
    // if ( strip_z ) datestr = datestr.replace( 'Z', '' );
    // return datestr;

    if ( ( typeof date == 'string' ) || ( date instanceof String ) ) {
        date = rkWebUtil.dateToDate( date, no_alert );
    }
    else if ( date instanceof Date ) {
        // Do nothing
        // This is here instead of a "not Temporal.Instant" (like in the
        //   commented-out aspirational implementationa above) so that
        //   browsers that don't know what Temporal.Instant is won't
        //   even evaluate the next block if a Date is passed.
    }
    else if ( date instanceof Temporal.Instant ) {
        let datestr = date.toString();
        if ( space_not_t ) datestr = datestr.replace( 'T', ' ' );
        if ( strip_z ) datestr = datestr.replace( 'Z', '' );
        return datestr;
    }
    else {
        window.alert( "Error: rkWebUtil.dateFormat requires a Temporal.Instant, Date, or String." );
    }

    // console.log(" Trying to format date " + date );
    var result = ( date.getUTCFullYear().toString().padStart(4, '0') + "-" +
                   (date.getUTCMonth()+1).toString().padStart(2, '0') + "-" +
                   date.getUTCDate().toString().padStart(2, '0') +
                   ( space_not_t ? " " : "T" ) +
                   date.getUTCHours().toString().padStart(2, '0') + ":" +
                   date.getUTCMinutes().toString().padStart(2, '0') + ":" +
                   date.getUTCSeconds().toString().padStart(2, '0') +
                   ( strip_z ? "" : "Z" ) );
    return result;
}

rkWebUtil.dateUTCFormat = function( date, space_not_t=false, strip_z=false )
{
    console.log( "rkWebUtil.dateUTCFormat is deprecated, just use dateFormat" );
    return rkWebUtil.dateFormat( date, space_not_t, strip_z )
}


rkWebUtil.validateWidgetDate = function( datewid, space_not_t=true, strip_z=true, emptyok=true ) {
    let datestr = datewid.value.trim();
    if ( datestr.length == 0 ) {
        if ( ! emptyok ) window.alert( "Empty date/time" );
        return
    }
    datewid.value = rkWebUtil.dateFormat( datestr, space_not_t, strip_z );
}

rkWebUtil.mjdOfDate = function( date, no_alert=false ) {
    date = rkWebUtil.dateToDate( date, no_alert=no_alert );
    let y = date.getUTCFullYear();
    let m = date.getUTCMonth() + 1;
    let d = date.getUTCDate();
    let h = date.getUTCHours();
    let minute = date.getUTCMinutes();
    let s = date.getUTCSeconds();
    let ms = date.getUTCMilliseconds();

    // Trusting wikipedia, which says with integer division (meaning -2.5/2 = -1, not -2)
    // JDN = (1461 × (Y + 4800 + (M − 14)/12))/4 +(367 × (M − 2 − 12 × ((M − 14)/12)))/12 − (3 × ((Y + 4900 + (M - 14)/12)/100))/4 + D − 32075
    // and (with float division):
    // JD = JDN + (hour-12)/24. + minute/1440. + second/86400.

    // Eric Weisstein's World of Astronomy says, for AD Gregorian dates:
    // JD = 367Y - INT(7(Y + INT((M+9)/12))/4)
    //      -INT(3(INT((Y + (M-9)/7)/100) + 1)/4)
    //      +INT(275M/9) + D + 1721028.5 + UT/24.
    // (https://scienceworld.wolfram.com/astronomy/JulianDate.html)

    // if ( h < 12 ) d -= 1;
    let jd = ( Math.trunc( 1461 * ( y + 4800 + Math.trunc( (m - 14) / 12 ) ) / 4 ) +
               + Math.trunc( (367 * (m - 2 - 12 * Math.trunc( (m - 14) / 12 ) ) ) / 12 )
               - Math.trunc( (3 * Math.trunc( (y + 4900 + Math.trunc( (m - 14) / 12) ) / 100 ) ) / 4 )  + d - 32075 )
    jd += ( (h-12) + ( minute + ( s + ms/1000. ) / 60. ) / 60. ) / 24.;
    // if (h < 12) jd += 1.;
    return jd - 2400000.5;
}

rkWebUtil.ymdOfMjd = function( mjd ) {
    // Again trusting Wikipeida...
    // That algorithm gives the Y-M-D for the *afternoon* at the beginning
    //  of the Julian day; since JD flips over at noon, that makes it
    //  complicated.  I *think* what Wikipedia means is that when
    //  JD = <something>.0, we get the date that will be right from
    //  noon until 23:59.  What I really want, though, is the
    //  date that will be right for the given mjd, which *does* flip
    //  over at a sane 00:00.
    //
    // Examples:
    // at jd=2,400,000.0:
    //   mjd = -0.5
    //   datetime = 1858-11-16 12:00:00
    // at jd=2,400,000.5:
    //   mjd = 0
    //   datetime = 1858-11-17 00:00:00
    //
    // If I understand what wikipedia is saying correctly, this
    //   algorithm will return 1858-11-16 for both of these dates,
    //   but what I wanted was 1858-11-17 for the second one.
    // What this means is that I want to add 0.5 to the jd
    //   to get the y-m-d that I really want... but then
    //   the algorithm wants an integer jd, so I think that
    //   no matter what I do, I'm going to be succeptible
    //   to floating-point roundoff when I'm right near
    //   the edge.

    // This is my weak attempt to mitigate the problems with roundoff
    // In mjdtodatetimebelow, I have something that should be more
    // reliable.
    let intmjd = Math.floor( mjd );
    let jd = Math.floor( intmjd + 2400000.5 + 0.5 );
    let y = 4716;
    let j = 1401;
    let m = 2;
    let n = 12;
    let r = 4;
    let p = 1461;
    let v = 3;
    let u = 5;
    let s = 153;
    let w = 2;
    let B = 274277;
    let C = -38;

    let f = jd + j + Math.floor( ( Math.floor( ( 4 * jd + B ) / 146097 ) * 3 ) / 4 ) + C;
    let e = r * f + v;
    let g = Math.floor( ( e % p ) / r );
    let h = u * g + w;
    let D = Math.floor( ( h % s ) / u ) + 1;
    let M = ( ( Math.floor( h / s ) + m ) % n ) + 1;
    let Y = ( Math.floor( e / p) ) - y + Math.floor( (n + m - M) / n );
    return [ Math.floor(Y), Math.floor(M), Math.floor(D) ];
}

rkWebUtil.dateOfMjd = function( mjd ) {
    let YMD = rkWebUtil.ymdOfMjd( mjd );
    let Y = YMD[0];
    let M = YMD[1];
    let D = YMD[2];
    // Try to handle floating point roundoff
    // Javascript's insistance that Dates are local time, with no way of
    // specifying time zone, is VERY ANNOYING.
    // let intmjd = rkWebUtil.mjdOfDate( new Date( Y, M-1, D, 0, 0, 0, 0 ) );
    let javascript_is_stupid = new Date();
    javascript_is_stupid.setUTCFullYear( Y );
    javascript_is_stupid.setUTCMonth( M-1 );
    javascript_is_stupid.setUTCDate( D );
    javascript_is_stupid.setUTCHours( 0 );
    javascript_is_stupid.setUTCMinutes( 0 );
    javascript_is_stupid.setUTCSeconds( 0 );
    javascript_is_stupid.setUTCMilliseconds( 0 );
    let intmjd = rkWebUtil.mjdOfDate( javascript_is_stupid );
    //This next thing will only happen with a floating-point
    //roundoff from 0.999999999.  In this case, just round up
    // to the next integer mjd
    if ( ( mjd - intmjd ) < 0 ) {
        intmjd -= 1;
    }
    let secs = ( mjd - intmjd ) * 24 * 3600;
    let h = Math.floor( secs / 3600 );
    let m = Math.floor( ( secs - 3600*h ) / 60 );
    let s = Math.floor( secs - 3600*h - 60*m );
    let mus = Math.floor( 1e6 * ( secs - 3600*h - 60*m - s ) + 0.5 )
    // Another floating point roundoff issue
    let soff = 0
    if ( mus >= 1000000 ) {
        mus -= 1000000;
        soff = 1;
    }
    let mssinceepoch = Date.UTC( Y, M-1, D, h, m, s, mus/1000. );
    if ( soff != 0 ) {
        mssinceepoch += 1000 * soff;
    }
    return new Date( mssinceepoch );
}




// **********************************************************************

rkWebUtil.hideOrShow = function( widget, parameter, hideparams, showparams, displaytype="block" ) {
    if ( showparams.includes( parameter ) ) {
        widget.style.display = displaytype;
    }
    else if ( hideparams.includes( parameter ) ) {
        widget.style.display = "none";
    }
    else {
        window.alert( "Programmer error: rkWebUtil.hideOrShow unknown parameter " + parameter );
    }
}

// **********************************************************************

rkWebUtil.hideOrShowButton = function( parent, hideablewidget, textafterhideshow,
                                       startshown=true, displaytype="block" ) {
    var button = document.createElement( "input" );
    button.setAttribute( "type", "button" );
    let title = startshown ? "Hide" : "Show";
    if ( ( textafterhideshow != null ) && ( textafterhideshow.length > 0 ) )
        title += " " + textafterhideshow;
    button.setAttribute( "value", title );
    button.addEventListener( "click", function() {
        let buttext;
        if ( button.value.substring(0, 4) == "Hide" ) {
            buttext = "Show";
            hideablewidget.style.display = "none";
        } else {
            buttext = "Hide";
            hideablewidget.style.display = displaytype;
        }
        if ( ( textafterhideshow != null ) && ( textafterhideshow.length > 0 ) )
            buttext += " " + textafterhideshow;
        button.setAttribute( "value", buttext );
    } );
    if ( parent != null ) parent.appendChild( button );
    return button;
}


// **********************************************************************
// Javascript's atob and btoa functions are disasters.  They don't
//   actually properly convert binary, they do weird things with and to
//   strings.  They certainly don't produce things you could send
//   somewhere else and use with base64 libraries anywhere else.  Also,
//   btoa can't eat an ArrayBuffer, even though that's what you read
//   files to.
//
// So I really know what I'm doing, I'm writing my own to actually
//   implement the standard, converting binary arryas to strings and back.
//   Of course, I *think* that javascript represents strings as UTF-16
//   internally, so you have to really treat the strings as encoded text,
//   and then decode them (manually) as ASCII to use them.
//
// These routines will be slow, so probably don't use them on big data.

rkWebUtil._b64letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
rkWebUtil._invb64letters = null;

rkWebUtil.b64encode = function( bytes )
{
    let i = 0;
    let encstr = '';

    while ( i+3 <= bytes.length ) {
        encstr += rkWebUtil._b64letters[ ( ( bytes[i]   & 0b11111100 ) >> 2 ) ];
        encstr += rkWebUtil._b64letters[ ( ( bytes[i]   & 0b00000011 ) << 4 ) +
                                         ( ( bytes[i+1] & 0b11110000 ) >> 4 ) ];
        encstr += rkWebUtil._b64letters[ ( ( bytes[i+1] & 0b00001111 ) << 2 ) +
                                         ( ( bytes[i+2] & 0b11000000 ) >> 6 ) ];
        encstr += rkWebUtil._b64letters[ ( ( bytes[i+2] & 0b00111111 ) ) ];
        i += 3;
    }

    let penultimatebyte = null;
    let ultimatebyte = null;
    if ( i < bytes.length ) {
        encstr += rkWebUtil._b64letters[ ( bytes[i] & 0b11111100 ) >> 2 ];
        penultimatebyte += ( bytes[i] & 0b00000011 ) << 4;
        if ( i+1 < bytes.length ) {
            penultimatebyte += ( bytes[i+1] & 0b11110000 ) >> 4;
            ultimatebyte = ( bytes[i+1] & 0b00001111 ) << 2;
        }
        encstr += rkWebUtil._b64letters[ penultimatebyte ];
        if ( ultimatebyte == null ) encstr += "==";
        else encstr += rkWebUtil._b64letters[ ultimatebyte ] + "=";
    }

    return encstr;
}


rkWebUtil.b64decode = function( text )
{
    if ( ( text.length % 4 ) != 0 ) {
        console.log( "ERROR : got b64 string of length " + text.length + ", which isn't a factor of 4" );
        return null;
    }

    // Making no assumptions about character encoding here
    // I could probably make this more efficient if I did
    if ( rkWebUtil._invb64letters == null ) {
        rkWebUtil._invb64letters = {};
        for ( let i in rkWebUtil._b64letters ) {
            rkWebUtil._invb64letters[ rkWebUtil._b64letters[i] ] = i;
        }
    }

    let len = text.length / 4 * 3;
    if ( text.substring( text.length-1, text.length ) == '=' ) {
        len -= 1;
        if ( text.substring( text.length-2, text.length-1 ) == '=' ) {
            len -= 1;
        }
    }
    let bytes = new Uint8Array( len );   // Initializes to zeros, I hope!

    let chardex = 0;
    let bytedex = 0;
    // There must be a cleverer way to do this
    while ( chardex < text.length ) {
        let encbyte0 = rkWebUtil._invb64letters[ text[chardex] ];
        let encbyte1 = rkWebUtil._invb64letters[ text[chardex+1] ];
        let encbyte2 = ( text[chardex+2] == "=" ) ? 0 : rkWebUtil._invb64letters[ text[chardex+2] ];
        let encbyte3 = ( text[chardex+3] == "=" ) ? 0 : rkWebUtil._invb64letters[ text[chardex+3] ];
        bytes[ bytedex ] = ( encbyte0 << 2 ) | ( ( encbyte1 & 0b110000 ) >> 4 );
        if ( bytedex+1 < len )
            bytes[ bytedex+1 ] = ( ( encbyte1 & 0b001111 ) << 4 ) | ( ( encbyte2 & 0b111100 ) >> 2 );
        if ( bytedex+2 < len ) {
            // Sigh.  Langauges that aren't strongly typed but still let you do bit operations.
            //   The "& 0b111111" on encbyte3 below should be wholly gratuitous, and yet without
            //   it there javascript was not doing the right things (it seemed to be wiping out
            //   any bits shifted over from encbyte2).  It would be better if I could explicitly
            //   declare these things as unit8.  (Or, maybe this is just javascript being
            //   mysterious and confusing, which is also a thing.)
            bytes[ bytedex+2 ] = ( ( encbyte2 & 0b000011 ) << 6 ) | ( encbyte3 & 0b111111 );
        }
        chardex += 4;
        bytedex += 3;
    }

    return bytes;
}


// For backwards compatibility with earlier versions of rkWebUtil:
// It's possible that this can replace b64encode above....
rkWebUtil.arrayBufferToB64 = function( buffer )
{
    // This will be wasteful if it's already a Uint8Array,
    //   but we want to be able to take either that or
    //   an ArrayBuffer
    let bytebuffer = new Uint8Array( buffer )
    let nbytes = bytebuffer.byteLength;
    let blob = '';
    for ( let i = 0 ; i < nbytes ; i += 1 ) {
        blob += String.fromCharCode( bytebuffer[i] );
    }
    let b64data = btoa( blob )
    return b64data;
}

// **********************************************************************

rkWebUtil.colorIntToCSSColor = function( colint ) {
    let r = Math.floor( colint / (65536) );
    let g = Math.floor( ( colint - r * 65536 ) / 256 );
    let b = colint - r * 65536 - g * 256;
    return '#' + r.toString(16).padStart(2,'0') + g.toString(16).padStart(2,'0') + b.toString(16).padStart(2,'0');
}

// **********************************************************************
// Use this with care outside of rkWebUtil, it's not quite as general
//   as it tries to look.  (For example, Arrays are shallow copied.)
    
rkWebUtil.paramParser = function( default_params={}, params={}, target={}, in_parser_params={} )
{
    // The defaults are what elemaker and related functions all need.
    let parser_params = { 'error_if_unknown': true,
                          'alert_if_unknown': true,
                          'alert_prefix': "Unknown parameters: ",
                          'assign_only_known': true,
                          'no_deep_classes': new Set( [ Element, Array ] ),
                          'recurse_params': {
                              'error_if_unknown': false,
                              'alert_if_unknown': false,
                              'alert_prefix': "Unknown (deep inside) parameters: ",
                              'assign_only_known': false,
                          }
                        };
    // Ugh.  The fact that I want the option for something different between top
    //   level and recursed levels makes this all brobdingnagian.
    let p = parser_params;
    let i = in_parser_params;
    if ( i.hasOwnProperty('error_if_unknown') ) p.error_if_unknown = Boolean( i.error_if_unknown );
    if ( i.hasOwnProperty('alert_if_unknown') ) p.alert_if_unknown = Boolean( i.alert_if_unknown );
    if ( i.hasOwnProperty('assign_only_known') ) p.assign_only_known = Boolean( i.assign_only_known );
    if ( i.hasOwnProperty('alert_prefix') ) p.alert_prefix = i.alert_prefix.toString();
    if ( i.hasOwnProperty('no_deep_classes') )
        p.no_deep_clases = p.no_deep_classes.union( new Set( i.no_deep_classes ) );

    if ( in_parser_params.hasOwnProperty( 'recurse_params' ) ) {
        let d = parser_params.recurse_params;
        let i = in_parser_params.recurse_params;
        if ( i.hasOwnProperty('error_if_unknown') ) p.error_if_unknown = Boolean( i.error_if_unknown );
        if ( i.hasOwnProperty('alert_if_unknown') ) p.alert_if_unknown = Boolean( i.alert_if_unknown );
        if ( i.hasOwnProperty('assign_only_known') ) p.assign_only_known = Boolean( i.assign_only_known );
        if ( i.hasOwnProperty('alert_prefix') ) p.alert_prefix = i.alert_prefix.toString();
        p.no_deep_classes = new Set( parser_params.no_deep_classes );
        if ( i.hasOwnProperty('no_deep_classes') )
             p.no_deep_classes = p.no_deep_classes.union( new Set( i.no_deep_classes ) );
    }

    // recurseception.  (Well, only one level.)  (Anyway, isn't "recurceception" a self-redundant word?)
    //   (And, to hell with deep copies.  Don't need it here.)
    parser_params.recurse_params.recurse_params = parser_params.recurse_params
    
    if ( parser_params.error_if_unknown || parser_params.alert_if_unknown ) {
        let unknowns = new Array();
        for ( let par of Object.keys(params) ) {
            if ( ! default_params.hasOwnProperty( par ) ) unknowns.push( par )
        }
        if ( unknowns.length > 0 ) {
            let msg = parser_params.alert_prefix + unknowns.join(", ");
            if ( parser_params.alert_if_unknown ) window.alert( msg );
            if ( parser_params.error_if_unknown ) throw new Error( msg );
        }
    }
    
    // Ugh.  Special cases.  I probably didn't get all the ones I want.  Can't just use rfdc
    //   (https://github.com/davidmarkclements/rfdc) because of the whole "only known" business.  Also, rfdc's
    //   constructorHandlers only match direct classes, not all subclasses, which becomes impractical for
    //   Element.
    // This would be easier of javasript just had a dict type and didn't conflate Object and dict.
    //   (Maybe I could use Map, but that's much less convenient in terms of syntax for passing
    //    optional parameters to functions.)  (So much to dislike about Javascript.)
    // ("bedeep" is trying to be a check for a dict).
    let bedeep = (val) => { if ( val == null ) return false;
                            if ( typeof(val) != 'object' ) return false;
                            for ( let cls of parser_params.no_deep_classes )
                                if ( val instanceof cls ) return false;
                            return true;
                          };
    let staging = {};
    let allparams = new Set( Object.keys( default_params ) );
    allparams = allparams.union( new Set( Object.keys( params ) ) );
    for ( let par of allparams ) {
        if ( ( params.hasOwnProperty(par) ) && ( default_params.hasOwnProperty(par) ) &&
             ( bedeep( params[par] ) ) && ( bedeep( default_params[par] ) )
           ) {
            staging[par] = {};
            rkWebUtil.paramParser( default_params[par], params[par], staging[par], parser_params.recurse_params );
        }
        else if ( ( params.hasOwnProperty(par) ) && ( params[par] instanceof Array ) ) {
            if ( default_params.hasOwnProperty(par) || ( ! parser_params.assign_only_known ) ) {
                staging[par] = [...params[par]];
            }
        }
        else if ( ( params.hasOwnProperty(par) ) && ( bedeep( params[par] ) ) ) {
            if ( default_params.hasOwnProperty(par) || ( ! parser_params.assign_only_known ) ) {
                staging[par] = {};
                // So.... this isn't *really* treating recursion parameters right.  Or is it?
                // Gah, so hard to think all the way about.
                let omgsocomplicated = { 'error_if_unknown': false,
                                         'alert_if_unknown': false,
                                         'assign_only_known': false,
                                         'recurse_params': {
                                             'error_if_unknown': false,
                                             'alert_if_unknown': false,
                                             'assign_only_known': false
                                         }
                                       };
                rkWebUtil.paramParser( params[par], {}, staging[par], omgsocomplicated );
            }
        }
        else if ( ( params.hasOwnProperty(par) ) ) {
            staging[par] = params[par];
        }
        else if ( default_params[par] instanceof Array ) {
            staging[par] = [...default_params[par]];
        }
        else if ( bedeep( default_params[par] ) ) {
            staging[par] = {};
            let omgsocomplicated = { 'error_if_unknown': false,
                                     'alert_if_unknown': false,
                                     'assign_only_known': false,
                                     'recurse_params': {
                                         'error_if_unknown': false,
                                         'alert_if_unknown': false,
                                         'assign_only_known': false
                                     }
                                   };
            rkWebUtil.paramParser( default_params[par], {}, staging[par], omgsocomplicated );
        }
        else {
            // Pretty sure logically this is all that's left
            staging[par] = default_params[par];
        }
    }

    // Since we've done all the deep copies we need to do already, we can just Object.assign
    Object.assign( target, staging );
};


// **********************************************************************
// **********************************************************************
// **********************************************************************
// A table that lets you sort by columns.
//
// To use:
//   * Instantiate the object, passing the stuff desribed in "to create".
//
//   * Add the "table" property of the object to your document.  (It's a
//     table document element.)  You can also add things to this
//     property's classList if you want.
//
// To create: new rkwebutil.SortableTable( data, fields, rowrenderer, props );
//
//   * data : A data array that is in one of two formats:
//       * A list of dicts.  Each dict has one entry that is the value for each
//             column in one row.  All dicts in the list must have the same fields.
//             (...may not actually need to be a list of dicts?  Rows will be accessed
//              via "for ( let row of data )", so whatever works with that.)
//       * A dict of lists.  The keys of the dict correspond to the columns of the table.
//             All lists must have the same length.  Must set the "dictoflists" field
//             of props to true in this case.
//
//   * fields : An array of strings, the attributes of data that
//     correspond to the columns.  If props.dictoflists is true, then
//     these are attributes of data; if props.dictoflists is false, then
//     these are the attributes of each element of data (which is itself
//     a list).
//
//   * rowrenderer : A function that renders one table row.  Takes as a
//     arguments ( data, fields, i ).  data is the same as the data that
//     was passed to the SortableTable constructor.  fields is the same
//     as was passed to the SortableTable constructor.  i depends on the
//     format of data.  If data is a list of dicts, then i is a
//     dictionary, one row of data (and you can probably ignore data).
//     If data is a dict of lists, then i is an integer, an index into
//     each list in data.
//
//     It must return a tr document element, which should have one
//     td for each thing in fields.  If you plan ahead, you can
//     ignore fields and just stuff the tds in order, knowing
//     a priori what fields is.  Or, if you like doing extra work
//     and are a good person, you can parse fields and do things that way.
//
//     This rowrenderer will be called exactly once during objection
//     creation for each row.  As such, it's safe for you to do things
//     like cache the rows created yourself inside this function, if for
//     some reason you want to poke into the table and edit the rows
//     later.
//
//   * props : optional additional arugments in a structure, can include:
//
//       * dictoflists: True if data is a dict of lists; otherwise, the code
//         will assume that data is a list of dicts.
//
//       * hdrs : a map of field name (from fields) → column header.
//         The latter is what gets rendered in the header row of the
//         table.  If not given, defaults to the property names.  Any
//         property names missing from this table will have the property
//         name rendered as the header.
//
//       * initsort : list of strings.  A description of how the data is initially sorted.
//            this is *only* used to render the table headers, the rows
//            is not sorted by this class when the table is first displayed.
//            This is a list of fields; each element of the list is a string
//            that should also be an element of fields, only starting with '+'
//            or '-' for incrementing or decrementing respectively.
//
//       * nosortfields : a list of fields (column header strings) that
//         the user should *not* be able to sort by.  By default, the
//         user can sort by all fields.
//
//       * tableclasses : list: CSS class names to assign to the table as a whole
//
//       * headerrowclasses : list of CSS class names to assign to the th elements of the header row
//
//       * headerlinkclass : a (single) "link" class for indicating things will happen
//            if you click on one of the titles in the header row, defaults to "link".
//
//       * colorclasses : a list of CSS class names, which are intended to hold
//         background color styling.
//
//       * colorlength : The first colorlength rows will be given the first class
//         in colorlcasses.  The second colorlength rows the second, the third etc.,
//         wrapping back to the first once the list is exhausted.  Used for
//         things like alternating grey and white backgrounds every three rows.
//
//       * headercallback : Optional.  A fucntion which is called after
//         the table header is rendered but before any rows are
//         rendered.  This will be called when the SortableTable object
//         is first instantiated, and every time the table is sorted.
//         Arguments are (table, ths), where table is the table document
//         element, and ths is a list of existing table headers.

rkWebUtil.SortableTable = class
{
    constructor( data, fields=null, rowrenderer=null, inprops )
    {
        let self = this;

        let props = { 'dictoflists': true,
                      'hdrs': {},
                      'nosortfields': [],
                      'initsort': [],
                      'tableclasses': [],
                      'headerrowclasses': [],
                      'headerlinkclass': 'link',
                      'colorclasses': [],
                      'colorlength': 3,
                      'headercallback': null,
                    }
        // Using just Object.assign here because, I THINK, in this case
        //   we want to keep all the references and not do deep copies.
        // (We do some copies of arrays below anyway.)
        Object.assign( props, inprops );

        if ( data == null ) {
            alert( "SortableTable: data cannot be null" );
            return
        }
        if ( fields == null ) {
            alert( "SortableTable: fields cannot be null" );
            return
        }
        if ( rowrenderer == null ) {
            alert( "SortableTable: rowrenderer cannot be null" );
            return;
        }

        this.fields = [...fields];
        this.hdrs = {};
        for ( let f of this.fields ) {
            if ( props.hdrs.hasOwnProperty( f ) )
                this.hdrs[ f ] = props.hdrs[ f ];
            else
                this.hdrs[ f ] = f;
        }

        this.data = data;
        this.dictoflists = props.dictoflists;
        this.nosortfields = props.nosortfields;
        this.sortfields = [...props.initsort];
        this.tableclasses = [...props.tableclasses];
        this.headerrowclasses = [...props.headerrowclasses];
        this.headerlinkclass = props.headerlinkclass;
        this.colorclasses = [...props.colorclasses];
        this.colorlength = props.colorlength;
        this.headercallback = props.headercallback;

        this.table = rkWebUtil.elemaker( "table", null, { "classes": this.tableclasses } );
        this.ths = this.addtableheader();

        this.tablerows = [];
        let colordex = 0;
        let countdown = this.colorlength;

        let dorow = (i) => {
            if ( countdown == 0 ) {
                colordex += 1;
                if ( colordex >= self.colorclasses.length ) colordex = 0;
                countdown = self.colorlength;
            }
            countdown -= 1;

            let tr = rowrenderer( self.data, self.fields, i );
            if ( colordex < self.colorclasses.length ) {
                tr.classList.add( self.colorclasses[colordex] );
            }
            self.table.appendChild( tr );
            self.tablerows.push( tr );
        }

        if ( this.dictoflists ) {
            for ( let i in this.data[ this.fields[0] ] ) dorow( i );
        }
        else {
            for ( let i of data ) dorow( i );
        }
    }

    addtableheader()
    {
        let self = this;
        let subscripts = [ '₀', '₁', '₂', '₃', '₄', '₅', '₆', '₇', '₈', '₉' ];
        let ths = []

        let tr = rkWebUtil.elemaker( "tr", this.table );
        for ( let field of this.fields ) {
            let th = rkWebUtil.elemaker( "th", tr, { "classes": this.headerrowclasses } );
            if ( this.nosortfields.indexOf( field ) >= 0 ) {
                rkWebUtil.elemaker( "text", th, { "text": this.hdrs[field] } );
            } else {
                let clickfunc = (e) => {
                    if ( self.sortfields.indexOf( '+' + field ) >= 0 )
                        self.resort_rows( field, false )
                    else
                        self.resort_rows( field, true );
                };
                let span = rkWebUtil.elemaker( "span", th, { "text": this.hdrs[field],
                                                             "classes": self.headerlinkclass,
                                                             "click": clickfunc } );
                let sortdex = self.sortfields.indexOf( '+' + field );
                if ( sortdex == 0 ) {
                    th.appendChild( document.createTextNode( '▲' ) );
                }
                else if ( ( sortdex > 0 ) && ( sortdex <= 9 ) ) {
                    th.appendChild( document.createTextNode( '▵' + subscripts[sortdex] ) );
                }
                sortdex = self.sortfields.indexOf( '-' + field );
                if ( sortdex == 0 ) {
                    th.appendChild( document.createTextNode( '▼' ) );
                }
                else if ( ( sortdex > 0 )  && ( sortdex <= 9 ) ) {
                    th.appendChild( document.createTextNode( '▿' + subscripts[sortdex] ) )
                }
            }
            ths.push( th );
        }
        if ( this.headercallback != null ) this.headercallback( this.table, ths );
        return ths;
    }

    resort_rows( field, increasing )
    {
        let self = this;

        let sorter = (a, b) => {
            for ( let field of self.sortfields ) {
                let incr = ( field[0] == '+' );
                let f = field.substring(1);
                let aval, bval;
                if ( self.dictoflists ) {
                    aval = self.data[f][a];
                    bval = self.data[f][b];
                } else {
                    aval = self.data[a][f];
                    bval = self.data[b][f];
                }
                if ( aval  > bval ) {
                    if ( incr )
                        return 1;
                    else
                        return -1;
                }
                else if ( aval < bval ) {
                    if ( incr )
                        return -1;
                    else
                        return 1;
                }
            }
            return 0;
        };

        // Remove field from the sort order if it's there
        let i = 0;
        while ( i < this.sortfields.length ) {
            if ( this.sortfields[i].substring( 1 ) == field )
                this.sortfields.splice( i, 1 );
            else
                i += 1;
        }
        // Add field to beginning of sort order
        if ( increasing )
            this.sortfields.splice( 0, 0, '+' + field );
        else
            this.sortfields.splice( 0, 0, '-' + field );

        let dexen = null;
        if ( self.dictoflists ) {
            dexen = Array.from( Array( this.data[ this.fields[0] ].length ).keys() );
        }
        else {
            dexen = Array.from( Object.keys( this.data ) );
        }
        dexen.sort( sorter );

        rkWebUtil.wipeDiv( this.table );
        this.ths = this.addtableheader();

        let colordex = 0;
        let countdown = this.colorlength;
        for ( let dex of dexen ) {
            if ( countdown == 0 ) {
                colordex += 1;
                if ( colordex >= this.colorclasses.length ) colordex = 0;
                countdown = this.colorlength;
            }
            countdown -= 1;

            this.tablerows[ dex ].classList.remove( ...this.colorclasses )
            if ( colordex < this.colorclasses.length )
                this.tablerows[ dex ].classList.add( this.colorclasses[colordex] );
            this.table.appendChild( this.tablerows[ dex ] );
        }
    }
};


// **********************************************************************
// **********************************************************************
// **********************************************************************
// Class for connecting to a given web server

rkWebUtil.Connector = class
{
    constructor( app, customreqheaders=null )
    {
        this.app = app;
        this.customreqheaders = customreqheaders;
    }

    // **********************************************************************
    // Utility function used in HTTP request callbacks to make
    //  sure the data is in.  Returns false if the data is not in,
    //  returns true if it is.  Returns null if there
    //  was an error (including non-JSON response).
    //
    // errorhandler is a function that takes a single argument
    // that argument will have property "error" which is a string message

    waitForJSONResponse( request, errorhandler=null )
    {
        var type;

        // console.log( "request.readyState = " + request.readyState +
        //              ", request.stauts = " + request.status );
        if (request.readyState === 4 && request.status === 200) {
            type = request.getResponseHeader("Content-Type");
            if (type === "application/json")
            {
                return true;
            }
            else
            {
                if ( errorhandler != null ) {
                    errorhandler( { "error": "Request didn't return JSON, instead returned " + type }  );
                }
                else {
                    window.alert("Request didn't return JSON.  Everything is broken.  Panic.");
                }
                return null;
            }
        }
        else if (request.readyState == 4) {
            if ( errorhandler != null ) {
                errorhandler( { "error": "HTTP status " + request.status + " : " + request.responseText } );
            }
            else {
                window.alert("Error, got back HTTP status " + request.status + " : " + request.responseText );
            }
            return null;
        }
        else {
            return false;
        }
    }

    // **********************************************************************
    // Utility funciton to create and send an XMLHttpRequest, and wait
    // for it to be fully finished before calling the handler.
    //   appcommand -- the thing after the webapp, e.g. "/getquestionset"
    //   data -- an object to be converted with JSON.stringify and sent
    //   handler -- a function to be called when the request has fully returned
    //              it will have one argument, the data from the request
    //   errorhandler -- a function that takes a single argument that will
    //                   have property "error" which is a string message
    //
    //   finalcall --  function that has takes no arguments that will always
    //                 be called (think "finally" from a try/catch/finally block).


    sendHttpRequest( appcommand, data, handler, errorhandler=null, finalcall=null )
    {
        let self = this;
        let req = new XMLHttpRequest();
        // Try to work around a common usage issue.  A double slash at
        //   the beginning will be interpreted by the browser as
        //   https:// rather than just as / -- that is, if this.app is
        //   "/" and appcommand is "/status", it will try to load
        //   "https://status" rather than "/status", which will break
        //   (due to cross-site scripting restrinctions, never mind
        //   "status" not existing as a server).
        if ( ( this.app.substring( this.app.length -1 ) == '/' ) && ( appcommand.substring( 0 , 1 ) == '/' ) )
            appcommand = appcommand.substring( 1 )
        req.open( "POST", this.app + appcommand );
        req.onreadystatechange = function() { self.catchHttpResponse( req, handler, errorhandler=errorhandler,
                                                                      finalcall=finalcall ) };
        req.setRequestHeader( "Content-Type", "application/json" );
        if ( this.customreqheaders != null ) {
            for ( let key in this.customreqheaders ) {
                req.setRequestHeader( key, this.customreqheaders[key] );
            }
        }
        req.send( JSON.stringify( data ) );
    }


    sendHttpRequestMultipartForm( appcommand, formdata, handler, errorhandler=null, finalcall=null )
    {
        let self = this;
        let req = new XMLHttpRequest();
        req.open( "POST", this.app + appcommand );
        req.onreadystatechange = function() { self.catchHttpResponse( req, handler, errorhandler, finalcall ) };
        req.send( formdata );
    }

    catchHttpResponse( req, handler, errorhandler=null, finalcall=null )
    {
        let jsonstate = this.waitForJSONResponse( req, errorhandler, finalcall );
        if ( ( jsonstate == null ) && ( finalcall != null) ) {
            finalcall();
            return;
        }
        if ( !jsonstate ) return;

        try {
            var statedata = JSON.parse( req.responseText );
        } catch (err) {
            window.alert( "Error parsing JSON! (" + err + ")" );
            console.trace();
            console.log( req.responseText );
            if ( finalcall != null ) finalcall();
            return;
        }
        if ( statedata.hasOwnProperty( "error" ) ) {
            if ( errorhandler != null ) {
                errorhandler( statedata );
            }
            else {
                window.alert( 'Error return: ' + statedata.error );
            }
            if ( finalcall != null ) finalcall();
            return;
        }
        handler( statedata );
        if ( finalcall != null ) finalcall();
    }

    sendHttpRequestGetRaw( appcommand, data, handler, errorhandler, finalcall=null )
    {
        let self = this;
        let req = new XMLHttpRequest();
        if ( ( this.app.substring( this.app.length -1 ) == '/' ) && ( appcommand.substring( 0 , 1 ) == '/' ) )
            appcommand = appcommand.substring( 1 )
        req.open( "POST", this.app + appcommand );
        req.onreadystatechange = function() { self.catchHttpResponseRaw( req, handler, errorhandler=errorhandler,
                                                                         finalcall=finalcall ) };
        req.setRequestHeader( "Content-Type", "application/json" );
        req.responseType = 'arraybuffer';
        req.send( JSON.stringify( data ) );
    }

    catchHttpResponseRaw( request, handler, errorhandler=null, finalcall=null )
    {
        // If in progress, just continue
        if ( request.readyState != 4 ) return;

        if ( request.status == 200 ) {
            handler( request.response );
        }
        else {
            let rtext;
            if ( request.responseType == "arraybuffer" ) {
                let decoder = new TextDecoder();
                rtext = decoder.decode( request.response )
            }
            else {
                rtext = request.responseText;
            }
            let errmsg = "Request came back with status " + request.status.toString() + ": " + rtext;
            if ( errorhandler != null )
                errorhandler( { "error":  errmsg } );
            else
                window.alert( errmsg );
        }

        if ( finalcall != null ) finalcall();
    }

    // This next function is probably how I should have done it all along instead of all the stuff above
    //
    // Call this, get back a promise.
    //   The second argument is an object that will be json-encoded and sent as POST data if not null.
    //   The third argument indicates that a json response is expected, and defaults to true.
    //   If the fourth argument is true, then there will be an window.alert on any error.
    // Call the then method of the promise with two arguments.
    //   The first argument of then is a callback called on successful return.  That callback itself
    //     takes a single argument, an object parsed from the returned json if retjson is true,
    //     otherwise the response object (whatever it is).
    //   The second argument of then is a callback called on an error or error response.  The error
    //     callback takes a single argument, which will an object with, at least, properties error, url,
    //     status, and text.
    //   If you don't give the second argument to then, the user will get an "unhandled reject" alert or something
    //     if there is an error.
    httpPromise( appcommand, json=null, retjson=true, alertonerror=false )
    {
        return new Promise( (resolve, reject) => {
            let req = new XMLHttpRequest();
            if ( appcommand.substring(0, 1) == '/' )
                appcommand = appcommand.substring( 1 );
            let slash = ( this.app.substring( this.app.length - 1 ) == '/' ) ? "" : "/";
            req.open( "POST", this.app + slash + appcommand );
            req.onload = (e) => {
                if ( req.status != 200 ) {
                    let rval = { "error": "Bad return status",
                                 "url": appcommand,
                                 "status": req.status,
                                 "text": ""
                               }
                    let alerttext = "Got error return status " + req.status;
                    if ( ( req.responseType == "text" ) || ( req.responseType == "" ) ) {
                        rval["text"] = req.responseText;
                        alerttext += ": " + req.responseText;
                    }
                    if ( alertonerror ) window.alert( alerttext );
                    console.log( alerttext );
                    reject( rval  );
                }
                else if ( retjson ) {
                    let contype = req.getResponseHeader( "Content-Type" );
                    if ( contype.substring( 0, 16 ) != "application/json" ) {
                        alerttext = "Error, got back " + contype + ", expected application/json";
                        if ( alertonerror ) window.alert( alerttext );
                        console.log( alerttext );
                        reject( { "error": "Not json",
                                  "url": appcommand,
                                  "status": req.status,
                                  "text": ( ( ( req.responseType == "text" ) || ( req.responseType == "" ) )
                                            ? req.responseText : "" )
                                } );
                    }
                    else {
                        try {
                            let statedata = JSON.parse( req.responseText );
                            if ( statedata.hasOwnProperty( "error" ) ) {
                                if ( ! statedata.hasOwnProperty("url") )
                                    statedata.url = appcommand;
                                if ( ! statedata.hasOwnProperty("status") )
                                    statedata.status = req.status;
                                if ( ! statedata.hasOwnProperty( "text" ) ) {
                                    if ( ( req.resposeType == "text" ) || ( req.reqponseType == "" ) ) {
                                        statedata.text = req.responseText;
                                    } else {
                                        statedata.text = "";
                                    }
                                }
                                reject( statedata );
                                return;
                            }
                            resolve( statedata );
                        } catch ( err ) {
                            window.alert( "Error parsing JSON! (" + err + ")" );
                            console.trace();
                            console.log( req.responseText );
                            reject( { "error": "Error parsing JSON! (" + err + ")",
                                      "url": appcommand,
                                      "status": req.status,
                                      "text": req.responseText
                                    } );
                        }
                    }
                }
                else {
                    resolve( req.response );
                };
            };
            req.onerror = (e) => {
                reject( { "error": "HTTP status: " + req.status,
                          "url": appcommand,
                          "status": req.status,
                          "text": ( ( ( req.responseType == "text" ) || ( req.responseType == "" ) )
                                    ? req.responseText : "" )
                        } );
            };
            if ( ! retjson ) req.responseType = 'arraybuffer';
            if ( json != null ) {
                req.setRequestHeader( "Content-Type", "application/json" );
                req.send( JSON.stringify( json ) );
            } else {
                req.send();
            }
        } );
    }

    // A version of httpPromise that lets you pass your two then callbacks all in one go.
    // alertonerror defaults to true if reject is null, otherwise false.
    httpPromise2( appcommand, json=null, accept=null, reject=null, retjson=true, alertonerror=undefined )
    {
        alertonerror = ( alertonerror === undefined ) ? ( reject == null ) : alertonerror;
        accept = ( accept == null ) ? (e)=>{} : accept;
        reject = ( reject == null ) ? (e)=>{} : reject;
        return this.httpPromise( appcommand, json, retjson, alertonerror ).then( accept, reject );
    }
}


// **********************************************************************
// I'm honestly not sure how I want to format text, but I THINK I
// want to have paragraphs separated by \n\n.  This strips all the <p>
// and </p> tags from the text to move to that convention.

rkWebUtil.stripparagraphtags = function(text)
{
    var verystartpar = new RegExp("^\s*<p>", "g");
    var startpar = new RegExp("\n\s*<p>", "g");
    var endpar = new RegExp("</p>\s*\n", "g");
    var veryendpar = new RegExp("</p>\s*$", "g");

    var newtext = text.replace(verystartpar, "");
    newtext = newtext.replace(startpar, "\n");
    newtext = newtext.replace(endpar, "\n");
    newtext = newtext.replace(veryendpar, "");

    return newtext;
}


// **********************************************************************
// Some basic HTML fixers

rkWebUtil.escapeHTML = function(text)
{
    var amp = /&/g;
    var lt = /</g;
    var gt = />/g;
    var qt = /'/g;
    var dblqt = /"/g;

    return ( text
             .replace( amp, "&amp;" )
             .replace( lt, "&lt;" )
             .replace( gt, "&gt;" )
             .replace( qt, "&quot;" )
             .replace( dblqt, "&#039;" )
           )
}

// **********************************************************************
// Formatting numbers that might be null, getting "" for null

rkWebUtil.fixedOrEmpty = function( val, digits=4 )
{
    if ( val === null ) {
        return "";
    } else {
        return val.toFixed( digits );
    }
}


rkWebUtil.exponentialOrEmpty = function( val, digits=4 )
{
    if ( val === null ) {
        return "";
    } else {
        return val.toExponential( digits );
    }
}


// **********************************************************************
// Format integer with commas

rkWebUtil.commafyInt = function( val )
{
    val = parseInt( val ).toString();
    let lastdex = val.length;
    let dex = val.length - 3;
    let retval = null;
    while ( dex > 0 ) {
        if ( val[dex] == '-' ) break;
        if ( retval === null ) {
            retval = val.substring( dex, lastdex );
        } else {
            retval = val.substring( dex, lastdex ) + "," + retval;
        }
        lastdex = dex;
        dex -= 3;
    }
    if ( retval === null ) {
        retval = val;
    } else {
        retval = val.substring( dex, lastdex ) + "," + retval;
    }
    return retval;
}

// **********************************************************************
// **********************************************************************
// **********************************************************************
// Class for creating a tabbed div.  To work, the css must have defined
// the following classes (overridable in params):
//    div.hbox          (horiziontal flex box)
//    button.tabsel     (selected tab)
//    button.tabunsel   (unselected tab)
//    div.tabdiv        (the overall div of the element with button and contents)
//    div.buttonboxdiv  (the div holding the buttons)
//    div.tabcontentdiv (the div holding the tab contents)
//
// Properties:
//   div : the overall div of the elemnt
//   divs : a dict of tabname → div element for the content divs
//
// Creates document element structure:
//    this.div  [ class list from params.tabdivcss, default [ 'tabdiv' ] ]
//       this.buttonbox  [ class list from params.buttonboxdivcss, default [ 'buttonboxdiv' ]
//       this.tabcontentdiv  [ class list from params.tabcontentdivcss, default [ 'tabcontetdivcss' ]
//          this.divs[ currenttab ]   [ currenttab is the name given to the first parameter of addTab,
//                                      the div is what was passed to the third parameter of addTab ]

rkWebUtil.Tabbed = function( parentdiv, params ) {
    this.hbox = 'hbox';
    this.tabselcss = 'tabsel';
    this.tabunselcss = 'tabunsel';
    this.tabdivcss = [ 'tabdiv' ];
    this.tabcontentdivcss = [ 'tabcontentdiv' ];
    this.buttonboxdivcss = [ 'buttonboxdiv' ];
    this.buttonelem = 'h3';
    Object.assign( this, structuredClone( params ) );

    this.selltab = null;
    this.tabs = [];
    this.buttons = {};
    this.divs = {};
    this.focuscallbacks = {};
    this.blurcallbacks = {};

    this.div = rkWebUtil.elemaker( "div", parentdiv, { "classes": this.tabdivcss } );
    this.buttonbox = rkWebUtil.elemaker( "div", this.div, { "classes": this.buttonboxdivcss } );
    this.tabcontentdiv = rkWebUtil.elemaker( "div", this.div, { "classes": this.tabcontentdivcss } );
}

rkWebUtil.Tabbed.prototype.hasTab = function( tab )
{
    return this.tabs.includes( tab );
}

rkWebUtil.Tabbed.prototype.addTab = function( tab, buttontext, div, sel=false,
                                              focuscallback=null, blurcallback=null )
{
    let self = this;

    this.tabs.push( tab );
    this.buttons[tab] = rkWebUtil.elemaker( "button", this.buttonbox,
                                            { "classes": [ this.tabunselcss ],
                                              "text": buttontext,
                                              "click": function() { self.selectTab( tab ) } } );
    this.divs[tab] = div;
    this.focuscallbacks[tab] = focuscallback;
    this.blurcallbacks[tab] = blurcallback;

    if ( sel ) this.selectTab( tab );
}

rkWebUtil.Tabbed.prototype.selectTab = function( tab )
{
    if ( this.seltab == tab ) return;

    if ( ( this.seltab != null ) && ( this.blurcallbacks[this.seltab] != null ) )
        this.blurcallbacks[this.seltab]();

    rkWebUtil.wipeDiv( this.tabcontentdiv );
    this.tabcontentdiv.appendChild( this.divs[ tab ] );

    for ( let buttab of this.tabs ) {
        if ( buttab == tab ) {
            this.buttons[buttab].classList.remove( this.tabunselcss );
            this.buttons[buttab].classList.add( this.tabselcss );
        }
        else {
            this.buttons[buttab].classList.remove( this.tabselcss );
            this.buttons[buttab].classList.add( this.tabunselcss );
        }
    }

    this.seltab = tab;
    if ( this.focuscallbacks[tab] != null )
        this.focuscallbacks[tab]();
}

rkWebUtil.Tabbed.prototype.hideTabs = function( tabs )
{
    if ( ! Array.isArray(tabs) ) tabs = [ tabs ];
    for ( let tab of tabs ) {
        if ( this.buttons.hasOwnProperty (tab ) ) {
            this.buttons[tab].style.display = "none";
        }
    }
}

rkWebUtil.Tabbed.prototype.showTabs = function( tab=null )
{
    if ( tab === null ) {
        for ( let tab in this.buttons ) {
            // I think inline-block is the default for buttons...
            this.buttons[tab].style.display = "inline-block";
        }
    }
    else {
        if ( ! Array.isArray(tabs) ) tabs = [ tabs ];
        for ( let tab of tabs ) {
            if ( this.buttons.hasOwnProperty( tab ) ) {
                this.buttons[tab].style.display = "inline-block";
            }
        }
    }
}


// **********************************************************************

export { rkWebUtil }

