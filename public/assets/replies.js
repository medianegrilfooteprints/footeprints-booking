// Ready replies for the Online Desk. Each request gets its message from its own details, the moment it arrives.
// {{Label}} or {{Label|value}} is something only the team knows (a price to check, a payment link): the desk shows a field for it,
// and the message can't be copied until it is filled in. Facts come from the hotel passport; nothing here promises a room or a time by itself.
window.FPReplies = (function(){
  function site(){ return window.FPReplies.site || location.origin; }        // the guests' address, not the desk's
  var WA = '+1 (855) 822-3591';
  function v(d, k){ var x = d[k]; return x && x !== '-' && x !== 'Not set' && x !== 'No' && x !== 'No transfer' ? String(x).trim() : ''; }
  function lines(list){ return list.filter(function(x){ return x && x[1]; }).map(function(x){ return x[0] + ': ' + x[1]; }).join('\n'); }
  function join(parts){ return parts.filter(Boolean).join('\n\n'); }
  function biggest(s){ var m = String(s || '').match(/\d+/g); return m ? Math.max.apply(null, m.map(Number)) : 0; }
  function letter(q, me, team, parts){
    var first = (q.name || '').trim().split(/\s+/)[0] || 'there';
    return 'Hello ' + first + ',\n\n' + join(parts) + '\n\nIf you have any questions, reply to this message or WhatsApp us on ' + WA + '.\n\nWarm regards,\n' + (me || '{{Your name}}') + '\n' + team + '\nNegril FootePrints Hotel';
  }
  var bullets = function(s){ return s.split(' | ').map(function(x){ return '• ' + x; }).join('\n'); };

  function rooms(q, d, me){
    var T = 'Reservations', room = v(d, 'Room') || '{{Room}}', inn = v(d, 'Check-in'), out = v(d, 'Check-out'), when = v(d, 'When') || q.when_text || '', ai = v(d, 'All-Inclusive Plan'), tr = v(d, 'Airport transfer'), also = v(d, 'Please also arrange');
    var dates = inn ? [['Check-in', inn + ', from 3 PM'], ['Check-out', out && out + ', by 12 PM']] : [['Dates', when || '{{Dates}}']];
    var est = v(d, 'Estimated total').replace(/ \(without.*$/, '');
    var any = /^(no preference|any|not sure)/i.test(room), name = any ? '{{Room}}' : room, subject = 'Your stay at Negril FootePrints Hotel' + (inn ? ': ' + inn : '');
    return [
      { label:'The room is available', subject:subject, text:letter(q, me, T, [
        'Thank you for your request. We have good news: the ' + name + ' is available for your dates.',
        lines([['Room', name]].concat(dates, [['Guests', q.guests], ['Total with taxes and service charge', '{{Total, please check|' + est + '}}']])) + '\nContinental breakfast is included.',
        v(d, 'Local rate') && 'Your 10% local rate is applied to the room. Please bring a Jamaican ID or proof of residence to check-in.',
        ai && 'We’ve added the All-Inclusive Plan. It covers each night of your stay, from check-in at 3 PM until check-out at 12 PM. It’s an optional plan for your meals and drinks, as we’re not an all-inclusive resort.',
        tr && 'Airport transfer from Montego Bay: ' + tr.replace(' · ', ', ').toLowerCase() + ', taxes included. Please send us your flight number and arrival time.',
        also && 'You also asked about: ' + also + '. {{Your answer about: ' + also.slice(0, 40) + '}}',
        'To confirm your room, please {{How to pay, with the link}}. We can hold it for you until {{Hold until}}.',
        'At check-in you’ll need a photo ID and a card for a US$200 pre-authorisation, released within 24 hours of check-out.']) },
      { label:'The room is not available', subject:subject, text:letter(q, me, T, [
        'Thank you for your request. Unfortunately, the ' + name + ' is fully booked for your dates' + (inn ? ', ' + inn + ' to ' + out.replace(/ \(.*\)$/, '') : '') + '.',
        'We’d love to welcome you, so here is what we can offer instead: {{Another room or dates, with the price}}. Continental breakfast is included.',
        'Would you like us to hold it for you?']) },
      { label:'Checking in, no answer yet', subject:subject, text:letter(q, me, T, [
        'We wrote to you about your stay' + (inn ? ' from ' + inn : '') + ' and wanted to check that our message reached you.',
        'Would you still like the ' + name + '? If your plans or dates have changed, tell us and we’ll look for what suits you best.']) }];
  }
  function unfinished(q, d, me){                           // a guest started a room booking on the website and left
    var r = rooms(q, d, me), room = v(d, 'Room'), inn = v(d, 'Check-in'), out = v(d, 'Check-out');
    return [{ label:'Help to finish the booking', subject:'Your booking at Negril FootePrints Hotel', text:letter(q, me, 'Reservations', [
      'Thank you for choosing Negril FootePrints Hotel. We noticed that your booking on our website wasn’t finished, so your room isn’t confirmed yet. We’d love to help.',
      lines([['Room', room], ['Check-in', inn], ['Check-out', out], ['Guests', q.guests]]),
      'Would you still like to stay with us? Just reply to this message, and we’ll check the room and help you finish the booking.',
      'If something didn’t work on the payment page, please tell us what you saw, and we’ll sort it out.']) }, r[0], r[1]];
  }
  function celebrations(q, d, me){
    var what = v(d, 'Celebrating'), wed = /wedding/i.test(what), g = biggest(q.guests), T = 'Weddings and Events', thing = wed ? 'wedding' : what && !/other|celebration/i.test(what) ? what.toLowerCase() : 'celebration';
    var P = [[10, 'Intimate Escape, up to 10 guests, from US$1,999: a beach venue for up to 2 hours, a bouquet and boutonniere, an officiant and coordinator, a one-tier cake and sparkling wine, and a candlelight dinner for two'],
      [25, 'White Lux, up to 25 guests, from US$4,700: all-white roses, a floral arch, Chiavari chairs, cocktail tables, an officiant and coordinator, sparkling wine, cake and hors d’oeuvres'],
      [50, 'FootePrints Signature Experience, up to 50 guests, from US$8,999: a rose bouquet, floral pedestals, a reception tablescape, a beachfront or Gatsby’s venue for up to 4 hours, an officiant and coordinator, cake and a sparkling wine toast']];
    var fit = wed && g && g <= 50 ? P.filter(function(p){ return g <= p[0]; })[0] : null, subject = 'Your ' + thing + ' at Negril FootePrints Hotel';
    return [
      { label:'First reply', subject:subject, text:letter(q, me, T, [
        'Thank you for thinking of us for your ' + thing + '. We’d love to help you plan it.',
        'Here is what we have from you:\n' + lines([['Date', v(d, 'Date') || v(d, 'When')], ['Guests', q.guests], ['Where', v(d, 'Where')], ['Rooms for guests', v(d, 'Rooms for guests')]]),
        '{{Is the date free? Write it as a sentence}}',
        fit && 'For a wedding of your size, this package is a good place to start:\n• ' + fit[1] + '.\nThe price is plus 10% tax, and rooms are booked separately. We can shape the details around you.',
        wed && g > 50 && 'For a wedding of your size, we’ll prepare a proposal made for you, with the ceremony, the reception and rooms for your guests.',
        'To prepare the next step, could you tell us:\n• Is your date fixed, or are you flexible?\n• What matters most to you on the day?\n• When is a good time for a call this week, and on which number?']) },
      { label:'Checking in, no answer yet', subject:subject, text:letter(q, me, T, [
        'We wrote to you about your ' + thing + ' and wanted to check that our message reached you.',
        'Are you still thinking of celebrating with us? We’re happy to answer questions, or to show you the hotel if you’re in Negril.']) }];
  }
  function retreats(q, d, me){
    var org = v(d, 'Company') || v(d, 'Brand / community'), host = !!v(d, 'Brand / community'), T = host ? 'Partnerships' : 'Reservations', subject = (org ? org + ' at ' : 'Your group at ') + 'Negril FootePrints Hotel';
    return [
      { label:'First reply', subject:subject, text:letter(q, me, T, [
        host ? 'Thank you for sharing your idea with us. We’d love to hear more about it.' : 'Thank you for thinking of us for your ' + (v(d, 'Trip') || 'group stay').toLowerCase() + '. We’d love to host you.',
        'Here is what we have from you:\n' + lines([['Group', org], ['Event', v(d, 'Event')], ['Dates', v(d, 'Dates') || v(d, 'When')], ['Group size', q.guests], ['You would like', v(d, 'Would like')], ['Staying at the hotel', v(d, 'Staying at the hotel')]]),
        '{{Are the dates free? Write it as a sentence}}',
        'We’re a family-owned hotel with 32 rooms on Seven Mile Beach. Groups can stay in two ways:\n• A group block, where each guest books and pays for their own room with your group code.\n• The whole hotel, with all 32 rooms for your group.',
        'To prepare a proposal, could you tell us:\n• How many rooms do you need, and how many guests will share?\n• Are your dates fixed, or are you flexible?\n• Which meals and activities would you like us to plan?\n• When is a good time for a call this week?']) },
      { label:'Checking in, no answer yet', subject:subject, text:letter(q, me, T, [
        'We wrote to you about ' + (org ? org + '’s stay' : 'your group stay') + ' and wanted to check that our message reached you.',
        'Are you still looking at these dates? If anything has changed, tell us and we’ll adjust the proposal.']) }];
  }
  function spa(q, d, me){
    var T = 'Audrey’s Spa', tr = v(d, 'Treatments'), day = v(d, 'Preferred date') || v(d, 'When'), win = v(d, 'Time window'), alt = v(d, 'Other date'), who = v(d, 'Guest'), here = /staying/i.test(who), subject = 'Your treatment at Audrey’s Spa' + (day ? ': ' + day : '');
    return [
      { label:'The time is confirmed', subject:subject, text:letter(q, me, T, [
        'Thank you for choosing Audrey’s Spa. Your booking is confirmed.',
        (tr ? bullets(tr) + '\n' : '') + lines([['Date', day || '{{Date}}'], ['Time', '{{Time}}'], ['Total with tax and service charge', '{{Total, please check|' + v(d, 'Estimated total') + '}}']]),
        here ? 'You can pay by card or charge it to your room.' : 'You can pay by card at the hotel. The property is cashless.',
        'If your plans change, please tell us as early as you can.']) },
      { label:'Offer another time', subject:subject, text:letter(q, me, T, [
        'Thank you for choosing Audrey’s Spa. Unfortunately, we’re fully booked on ' + (day || 'that day') + (win ? ', ' + win : '') + '.',
        'We can offer you {{Other times, with dates}}.' + (alt ? ' You also mentioned ' + alt + '.' : ''), 'Which would you like? We’ll hold it for you as soon as you reply.']) }];
  }
  function group(q, d, me){
    var T = 'Gatsby’s Restaurant', day = v(d, 'Date') || v(d, 'When'), time = v(d, 'Time'), subject = 'Your group table' + (day ? ': ' + day : '');
    return [
      { label:'The table is available', subject:subject, text:letter(q, me, T, [
        'Thank you for choosing us for your group. We have a table for you.',
        lines([['Date', day || '{{Date}}'], ['Time', time || '{{Time}}'], ['Guests', q.guests], ['Where', v(d, 'Where')], ['Seating', v(d, 'Seating') === 'No preference' ? '' : v(d, 'Seating')], ['Occasion', v(d, 'Occasion')]]),
        'Groups of 6 or more pay a US$100 non-refundable deposit. To confirm your table, please {{How to pay the deposit}} by {{Pay by}}.',
        'Is there anything we should know, such as allergies, a high chair or a cake for your celebration?']) },
      { label:'Offer another time', subject:subject, text:letter(q, me, T, [
        'Thank you for choosing us for your group. Unfortunately, we don’t have a table for ' + (q.guests || 'your group') + ' at ' + (time || 'that time') + ' on ' + (day || 'that evening') + '.',
        'We can offer you {{Other times, with dates}}. Which would you like?']) }];
  }
  function waitlist(q, d, me){
    var T = 'Gatsby’s Restaurant', title = v(d, 'Event') || 'our special evening', day = v(d, 'Date'), time = v(d, 'Time'), link = site() + '/table/' + (q.date ? '?date=' + q.date : '');
    return [
      { label:'Tables are open', subject:'Bookings are open: ' + title + (day ? ', ' + day : ''), text:letter(q, me, T, [
        'Good news: tables are now open for ' + title + (day ? ' on ' + day : '') + '.',
        'You asked for a table for ' + (q.guests || 'you') + (time ? ' at ' + time : '') + '. You can see the details and reserve here:\n' + link,
        'Seating is limited, so please reserve ahead.']) },
      { label:'The evening isn’t going ahead', subject:title + (day ? ', ' + day : ''), text:letter(q, me, T, [
        'Thank you for your interest in ' + title + (day ? ' on ' + day : '') + '. Unfortunately, the special dinner isn’t going ahead this time.',
        'We’d still love to welcome you for dinner. You can reserve a table for another evening here:\n' + site() + '/table/']) }];
  }
  var MAKE = { unfinished:unfinished, rooms:rooms, celebrations:celebrations, retreats:retreats, spa:spa, group:group, waitlist:waitlist };
  return { make:function(q, me){ return (MAKE[q.kind] || group)(q, q.data || {}, me || ''); } };
})();
