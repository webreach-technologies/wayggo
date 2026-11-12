<?php
/**
 * Settings for the website form handler (public/api/send-form.php).
 *
 * HOW TO USE
 * 1. Copy this file and name the copy  form-config.php
 * 2. Fill in the API key below.
 * 3. Upload it to the server OUTSIDE the website folder (public_html), here:
 *      /home/<your-bluehost-user>/wayggo-private/form-config.php
 *    i.e. in cPanel File Manager: Home folder → new folder "wayggo-private",
 *    next to public_html — NOT inside it.
 *
 * Never commit the real form-config.php to git, and never put it inside the
 * website folder — it holds the SendGrid API key.
 */

return [
    // SendGrid API key with "Mail Send" permission only. Starts with "SG."
    'sendgrid_api_key' => 'PASTE-YOUR-SENDGRID-API-KEY-HERE',

    // Sender. Must be on a domain authenticated in SendGrid
    // (Settings → Sender Authentication), or a verified single sender.
    'from_email' => 'no-reply@wayggocharters.com',
    'from_name'  => 'WAYGGO Charters',

    // Who receives the lead emails.
    // TESTING (now): only Vishal receives them.
    'team_to'  => ['vishal.webreach@gmail.com'],
    'team_cc'  => [],
    'team_bcc' => [],

    // LIVE (later): replace the three lines above with these.
    // 'team_to'  => ['info@wayggocharters.com'],
    // 'team_cc'  => ['leads.webreach@gmail.com'],
    // 'team_bcc' => ['vishal.webreach@gmail.com'],

    // When a customer replies to their confirmation email, it goes here.
    'customer_reply_to' => 'info@wayggocharters.com',

    // Only accept submissions sent from these sites.
    'allowed_origins' => [
        'https://wayggocharters.com',
        'https://www.wayggocharters.com',
    ],

    // Time zone used for "submitted at" times in the emails.
    'timezone' => 'America/New_York',

    // Testing only: set to a folder path to SAVE emails there instead of
    // sending them. Leave as null on the live server.
    'dry_run_dir' => null,
];
