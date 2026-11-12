<?php
/**
 * WAYGGO Charters — website form handler.
 *
 * Receives a POST from any of the site's 4 forms, then uses the SendGrid API
 * to send:
 *   1. a lead email to the team (with any attachments), reply-to = customer
 *   2. a confirmation email to the customer
 * and answers with JSON: { ok: true, ref: "WG-..." } or { ok: false, error }.
 *
 * Secrets (API key, sender and recipient addresses) are NOT in this file.
 * They live in form-config.php, which sits OUTSIDE the public web folder:
 *
 *   /home/<user>/wayggo-private/form-config.php  <- config (private)
 *   /home/<user>/public_html/api/send-form.php   <- this file (public)
 *
 * See frontend/server/form-config.example.php for the config template.
 */

declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');

const MAX_TOTAL_UPLOAD_BYTES = 20 * 1024 * 1024; // 20MB per submission
const MAX_FILES = 10;
const MAX_FIELD_LENGTH = 5000;
const RATE_LIMIT_COUNT = 10;         // submissions allowed…
const RATE_LIMIT_WINDOW = 10 * 60;   // …per IP in this many seconds
const HONEYPOT_FIELD = 'website';

// File types accepted as attachments, and the MIME type sent to SendGrid.
const ALLOWED_FILE_TYPES = [
    'pdf'  => 'application/pdf',
    'doc'  => 'application/msword',
    'docx' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'jpg'  => 'image/jpeg',
    'jpeg' => 'image/jpeg',
    'png'  => 'image/png',
    'gif'  => 'image/gif',
    'webp' => 'image/webp',
    'heic' => 'image/heic',
    'heif' => 'image/heif',
    'bmp'  => 'image/bmp',
    'tif'  => 'image/tiff',
    'tiff' => 'image/tiff',
];

// Each form: a label for the email, and its fields in display order.
// A key ending in "Area" (e.g. pickupArea) isn't posted directly: it's built
// from <prefix>City, <prefix>State and <prefix>Country, which the forms send
// when the visitor picks a Google address suggestion. Team email only.
const FORMS = [
    'hero-quote' => [
        'label'  => 'Quick Quote Request',
        'fields' => [
            'name'           => 'Full Name',
            'email'          => 'Email',
            'phone'          => 'Phone',
            'passengers'     => 'No. of Passengers',
            'pickup'          => 'Pickup Address',
            'pickupArea'      => 'Pickup City / State',
            'pickupDateTime'  => 'Pickup Date & Time',
            'destination'     => 'Destination Address',
            'destinationArea' => 'Destination City / State',
            'returnDateTime' => 'Return Date & Time',
            'itinerary'      => 'Brief Itinerary',
        ],
    ],
    'contact' => [
        'label'  => 'Contact Page Request',
        'fields' => [
            'name'       => 'Name',
            'email'      => 'Email',
            'phone'      => 'Phone / WhatsApp',
            'agencyName' => 'Agency / Company',
            'message'    => 'Trip Details',
        ],
    ],
    'quick-quote' => [
        'label'  => 'Tour Bus Quick Request',
        'fields' => [
            'tourBus' => 'Tour Bus',
            'name'    => 'Full Name',
            'email'   => 'Email',
            'phone'   => 'Phone',
            'info'    => 'Additional Info / Itinerary',
        ],
    ],
    'tour-bus-booking' => [
        'label'  => 'Tour Bus Booking Request',
        'fields' => [
            'tourBus'        => 'Tour Bus',
            'tripType'       => 'Trip Type',
            'pickupAddress'  => 'Pickup Address',
            'pickupArea'     => 'Pickup City / State',
            'pickupDateTime' => 'Pickup Date & Time',
            'groupName'      => 'Group Name',
            'name'           => 'Full Name',
            'email'          => 'Email',
            'phone'          => 'Phone',
            'passengers'     => 'No. of Passengers',
            'bus'            => 'Bus Selected',
            'bookingType'    => 'Booking Preference',
            'additionalInfo' => 'Additional Info',
        ],
    ],
];

const GENERIC_ERROR = "Sorry, we couldn't send your request right now. Please try again, or email us at info@wayggocharters.com.";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function respond(int $status, array $body): void
{
    http_response_code($status);
    echo json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

function fail(int $status, string $publicMessage, string $logMessage = ''): void
{
    if ($logMessage !== '') {
        error_log('[wayggo-form] ' . $logMessage);
    }
    respond($status, ['ok' => false, 'error' => $publicMessage]);
}

function load_config(): array
{
    $candidates = [];
    $env = getenv('WAYGGO_FORM_CONFIG');
    if (is_string($env) && $env !== '') {
        $candidates[] = $env;
    }
    // Look for wayggo-private/form-config.php in each folder above this one,
    // so it's found in the hosting home folder (/home/<user>/) whether the
    // site is in public_html/ or in an add-on domain folder inside it.
    $dir = dirname(__DIR__);
    for ($i = 0; $i < 4; $i++) {
        $parent = dirname($dir);
        if ($parent === $dir) {
            break;
        }
        $dir = $parent;
        $candidates[] = $dir . '/wayggo-private/form-config.php';
    }

    foreach ($candidates as $path) {
        if (is_file($path)) {
            $config = require $path;
            if (is_array($config)) {
                return $config;
            }
        }
    }
    fail(500, GENERIC_ERROR, 'Config file not found. Looked in: ' . implode(', ', $candidates));
    return [];
}

/** Trimmed, length-limited text with control characters removed (newlines kept). */
function clean_text($value, int $max = MAX_FIELD_LENGTH): string
{
    if (!is_string($value)) {
        return '';
    }
    // Repair broken characters (shown as "?") instead of dropping the whole field.
    if (function_exists('mb_check_encoding') && !mb_check_encoding($value, 'UTF-8')) {
        $value = mb_convert_encoding($value, 'UTF-8', 'UTF-8');
    }
    $value = str_replace(["\r\n", "\r"], "\n", $value);
    $value = preg_replace('/[^\P{C}\n\t]/u', '', $value) ?? '';
    $value = trim($value);
    if (function_exists('mb_substr')) {
        return mb_substr($value, 0, $max);
    }
    return substr($value, 0, $max);
}

/** Single-line version, for names and subjects. */
function one_line(string $value, int $max = 150): string
{
    return clean_text(preg_replace('/\s+/', ' ', $value) ?? '', $max);
}

function e(string $value): string
{
    return htmlspecialchars($value, ENT_QUOTES | ENT_HTML5, 'UTF-8');
}

function client_ip(): string
{
    return isset($_SERVER['REMOTE_ADDR']) ? (string) $_SERVER['REMOTE_ADDR'] : 'unknown';
}

/** Simple per-IP limit, stored in the server's temp folder. Never blocks on its own errors. */
function rate_limited(): bool
{
    $file = rtrim(sys_get_temp_dir(), '/\\') . '/wayggo_form_' . md5(client_ip());
    $now = time();
    $times = [];
    $raw = @file_get_contents($file);
    if ($raw !== false) {
        $decoded = json_decode($raw, true);
        if (is_array($decoded)) {
            foreach ($decoded as $t) {
                if (is_int($t) && $t > $now - RATE_LIMIT_WINDOW) {
                    $times[] = $t;
                }
            }
        }
    }
    if (count($times) >= RATE_LIMIT_COUNT) {
        return true;
    }
    $times[] = $now;
    @file_put_contents($file, json_encode($times), LOCK_EX);
    return false;
}

function origin_allowed(array $config): bool
{
    $allowed = isset($config['allowed_origins']) && is_array($config['allowed_origins']) ? $config['allowed_origins'] : [];
    if (!$allowed || empty($_SERVER['HTTP_ORIGIN'])) {
        return true;
    }
    return in_array(rtrim((string) $_SERVER['HTTP_ORIGIN'], '/'), $allowed, true);
}

function ini_bytes(string $value): int
{
    $value = trim($value);
    $number = (int) $value;
    switch (strtolower(substr($value, -1))) {
        case 'g': return $number * 1024 * 1024 * 1024;
        case 'm': return $number * 1024 * 1024;
        case 'k': return $number * 1024;
    }
    return $number;
}

function format_bytes(int $bytes): string
{
    if ($bytes >= 1024 * 1024) {
        return number_format($bytes / (1024 * 1024), 1) . ' MB';
    }
    return max(1, (int) round($bytes / 1024)) . ' KB';
}

/** Uploaded files as SendGrid attachments. Returns [attachments, summary list] or fails. */
function collect_attachments(): array
{
    if (empty($_FILES['attachments'])) {
        return [[], []];
    }
    $f = $_FILES['attachments'];
    $count = is_array($f['name']) ? count($f['name']) : 1;
    $pick = function (string $key, int $i) use ($f) {
        return is_array($f[$key]) ? $f[$key][$i] : $f[$key];
    };

    $attachments = [];
    $summary = [];
    $total = 0;
    for ($i = 0; $i < $count; $i++) {
        $error = (int) $pick('error', $i);
        if ($error === UPLOAD_ERR_NO_FILE) {
            continue;
        }
        $original = one_line(basename((string) $pick('name', $i)), 120);
        if ($error === UPLOAD_ERR_INI_SIZE || $error === UPLOAD_ERR_FORM_SIZE) {
            fail(413, 'One of the attached files is too large. Attachments can be up to 20MB in total.');
        }
        if ($error !== UPLOAD_ERR_OK || !is_uploaded_file((string) $pick('tmp_name', $i))) {
            fail(400, "We couldn't read the attached file \"$original\". Please try attaching it again.", "Upload error $error for $original");
        }
        if (count($attachments) >= MAX_FILES) {
            fail(400, 'Please attach no more than ' . MAX_FILES . ' files.');
        }
        $ext = strtolower(pathinfo($original, PATHINFO_EXTENSION));
        if (!isset(ALLOWED_FILE_TYPES[$ext])) {
            fail(400, "\"$original\" isn't a supported file type. Please attach a PDF, Word document, or image.");
        }
        $size = (int) $pick('size', $i);
        $total += $size;
        if ($total > MAX_TOTAL_UPLOAD_BYTES) {
            fail(413, 'Attachments can be up to 20MB in total. Please remove a file and try again.');
        }
        $content = file_get_contents((string) $pick('tmp_name', $i));
        if ($content === false) {
            fail(500, GENERIC_ERROR, "Could not read uploaded file $original");
        }
        $safeName = preg_replace('/[^A-Za-z0-9._ -]/', '_', $original) ?: ('attachment.' . $ext);
        $attachments[] = [
            'content'     => base64_encode($content),
            'filename'    => $safeName,
            'type'        => ALLOWED_FILE_TYPES[$ext],
            'disposition' => 'attachment',
        ];
        $summary[] = ['name' => $safeName, 'size' => format_bytes($size)];
    }
    return [$attachments, $summary];
}

/** Email objects for SendGrid, skipping blanks and any address already used in this email. */
function address_list($emails, array &$seen): array
{
    $list = [];
    foreach ((array) $emails as $email) {
        $email = trim((string) $email);
        $key = strtolower($email);
        if ($email === '' || isset($seen[$key]) || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            continue;
        }
        $seen[$key] = true;
        $list[] = ['email' => $email];
    }
    return $list;
}

function sendgrid_send(array $config, array $payload): bool
{
    // Test mode: save the email to a folder instead of sending it.
    if (!empty($config['dry_run_dir'])) {
        $dir = rtrim((string) $config['dry_run_dir'], '/\\');
        $stamp = date('Ymd-His') . '-' . bin2hex(random_bytes(3));
        @file_put_contents("$dir/$stamp.json", json_encode($payload, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
        foreach ($payload['content'] as $part) {
            if ($part['type'] === 'text/html') {
                @file_put_contents("$dir/$stamp.html", $part['value']);
            }
        }
        return true;
    }

    $body = json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    $headers = [
        'Authorization: Bearer ' . $config['sendgrid_api_key'],
        'Content-Type: application/json',
    ];
    $url = 'https://api.sendgrid.com/v3/mail/send';

    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_POST           => true,
            CURLOPT_HTTPHEADER     => $headers,
            CURLOPT_POSTFIELDS     => $body,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_TIMEOUT        => 30,
        ]);
        $response = curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $curlError = curl_error($ch);
    } else {
        $context = stream_context_create(['http' => [
            'method'        => 'POST',
            'header'        => implode("\r\n", $headers),
            'content'       => $body,
            'timeout'       => 30,
            'ignore_errors' => true,
        ]]);
        $response = @file_get_contents($url, false, $context);
        $status = 0;
        $statusLine = isset($http_response_header[0]) ? $http_response_header[0] : '';
        if (preg_match('/\s(\d{3})\s/', $statusLine, $m)) {
            $status = (int) $m[1];
        }
        $curlError = '';
    }

    if ($status >= 200 && $status < 300) {
        return true;
    }
    error_log('[wayggo-form] SendGrid failed: HTTP ' . $status . ' ' . $curlError . ' ' . (is_string($response) ? $response : ''));
    return false;
}

// ---------------------------------------------------------------------------
// Email templates
// ---------------------------------------------------------------------------

// Logo in the email header is loaded from the live site (public/email/).
const SITE_URL = 'https://wayggocharters.com';

const C_NAVY = '#1A2744';
const C_YELLOW = '#FDEA01';
const C_TEXT = '#1F2937';
const C_MUTED = '#6B7280';
const C_LINE = '#ECEEF2';
const C_BG = '#F4F2EC';

function email_shell(string $preheader, string $inner, string $footer): string
{
    $font = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
    return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">'
        . '<meta name="viewport" content="width=device-width,initial-scale=1">'
        . '<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">'
        . '<title>WAYGGO Charters</title></head>'
        . '<body style="margin:0;padding:0;background:' . C_BG . ';-webkit-text-size-adjust:100%;">'
        . '<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">' . e($preheader) . '</div>'
        . '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:' . C_BG . ';">'
        . '<tr><td align="center" style="padding:32px 12px;">'
        . '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;font-family:' . $font . ';">'
        // Header
        . '<tr><td style="background:' . C_NAVY . ';border-radius:16px 16px 0 0;padding:20px 32px;">'
        . '<a href="' . SITE_URL . '/" style="text-decoration:none;">'
        . '<img src="' . SITE_URL . '/email/wayggo-logo.png" width="180" height="56" alt="WAYGGO Charters"'
        . ' style="display:block;border:0;outline:none;width:180px;height:56px;color:#FFFFFF;font-size:20px;font-weight:800;">'
        . '</a></td></tr>'
        . '<tr><td style="background:' . C_YELLOW . ';height:4px;line-height:4px;font-size:0;">&nbsp;</td></tr>'
        // Body
        . '<tr><td style="background:#FFFFFF;border-radius:0 0 16px 16px;padding:32px;color:' . C_TEXT . ';">'
        . $inner
        . '</td></tr>'
        // Footer
        . '<tr><td style="padding:20px 32px;text-align:center;font-size:12px;line-height:18px;color:' . C_MUTED . ';">'
        . $footer
        . '</td></tr>'
        . '</table></td></tr></table></body></html>';
}

function details_table(array $rows): string
{
    $html = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">';
    foreach ($rows as $row) {
        $html .= '<tr>'
            . '<td valign="top" style="width:38%;padding:12px 12px 12px 0;border-bottom:1px solid ' . C_LINE . ';font-size:13px;line-height:20px;color:' . C_MUTED . ';">' . e($row['label']) . '</td>'
            . '<td valign="top" style="padding:12px 0;border-bottom:1px solid ' . C_LINE . ';font-size:14px;line-height:20px;color:' . C_TEXT . ';font-weight:600;word-break:break-word;">' . $row['html'] . '</td>'
            . '</tr>';
    }
    return $html . '</table>';
}

function section_title(string $text): string
{
    return '<p style="margin:28px 0 4px;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:' . C_MUTED . ';">' . e($text) . '</p>';
}

function button(string $href, string $label): string
{
    return '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 4px;"><tr>'
        . '<td style="background:' . C_NAVY . ';border-radius:999px;">'
        . '<a href="' . e($href) . '" style="display:inline-block;padding:12px 26px;font-size:14px;font-weight:700;color:#FFFFFF;text-decoration:none;">' . e($label) . '</a>'
        . '</td></tr></table>';
}

function attachments_html(array $summary, string $note): string
{
    if (!$summary) {
        return '';
    }
    $items = '';
    foreach ($summary as $file) {
        $items .= '<tr><td style="padding:8px 12px;border-bottom:1px solid ' . C_LINE . ';font-size:14px;color:' . C_TEXT . ';">&#128206; ' . e($file['name'])
            . ' <span style="color:' . C_MUTED . ';font-size:12px;">(' . e($file['size']) . ')</span></td></tr>';
    }
    return section_title('Attachments')
        . '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:#F9F7F2;border-radius:10px;">' . $items . '</table>'
        . '<p style="margin:8px 0 0;font-size:12px;color:' . C_MUTED . ';">' . e($note) . '</p>';
}

/** One row per filled field; email and phone become links. */
function field_rows(array $fields, array $values): array
{
    $rows = [];
    foreach ($fields as $key => $label) {
        $value = isset($values[$key]) ? $values[$key] : '';
        if ($value === '') {
            continue;
        }
        if ($key === 'email') {
            $html = '<a href="mailto:' . e($value) . '" style="color:' . C_NAVY . ';">' . e($value) . '</a>';
        } elseif ($key === 'phone') {
            $tel = preg_replace('/[^0-9+]/', '', $value);
            $html = '<a href="tel:' . e((string) $tel) . '" style="color:' . C_NAVY . ';">' . e($value) . '</a>';
        } else {
            $html = nl2br(e($value), false);
        }
        $rows[] = ['label' => $label, 'html' => $html, 'text' => $value];
    }
    return $rows;
}

function rows_as_text(array $rows): string
{
    $lines = [];
    foreach ($rows as $row) {
        $value = str_replace("\n", "\n    ", $row['text']);
        $lines[] = $row['label'] . ":\n    " . $value;
    }
    return implode("\n\n", $lines);
}

// ---------------------------------------------------------------------------
// Request handling
// ---------------------------------------------------------------------------

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    fail(405, 'Method not allowed.');
}

// When the upload is bigger than PHP's post_max_size, PHP drops everything.
$contentLength = isset($_SERVER['CONTENT_LENGTH']) ? (int) $_SERVER['CONTENT_LENGTH'] : 0;
$postMax = ini_bytes((string) ini_get('post_max_size'));
if (empty($_POST) && $postMax > 0 && $contentLength > $postMax) {
    fail(413, 'Your attachments are too large. Attachments can be up to 20MB in total.', "POST of $contentLength bytes exceeds post_max_size");
}

$config = load_config();
date_default_timezone_set(isset($config['timezone']) ? (string) $config['timezone'] : 'America/New_York');

if (!origin_allowed($config)) {
    fail(403, GENERIC_ERROR, 'Blocked origin: ' . ($_SERVER['HTTP_ORIGIN'] ?? ''));
}

$formType = isset($_POST['form_type']) ? (string) $_POST['form_type'] : '';
if (!isset(FORMS[$formType])) {
    fail(400, GENERIC_ERROR, 'Unknown form_type: ' . substr($formType, 0, 50));
}
$form = FORMS[$formType];

$ref = 'WG-' . date('ymd') . '-' . strtoupper(bin2hex(random_bytes(2)));

// Honeypot: real visitors never see this field, bots usually fill it in.
// Pretend it worked so the bot moves on.
if (isset($_POST[HONEYPOT_FIELD]) && trim((string) $_POST[HONEYPOT_FIELD]) !== '') {
    error_log('[wayggo-form] Honeypot triggered from ' . client_ip());
    respond(200, ['ok' => true, 'ref' => $ref]);
}

if (rate_limited()) {
    fail(429, 'Too many requests from your connection. Please wait a few minutes and try again, or email us at info@wayggocharters.com.');
}

$values = [];
foreach ($form['fields'] as $key => $label) {
    if (substr($key, -4) === 'Area') {
        $prefix = substr($key, 0, -4);
        $parts = [];
        foreach (['City', 'State', 'Country'] as $part) {
            $parts[] = one_line(clean_text($_POST[$prefix . $part] ?? '', 100), 100);
        }
        $values[$key] = implode(', ', array_filter($parts, 'strlen'));
        continue;
    }
    $values[$key] = clean_text($_POST[$key] ?? '');
}
$values['name'] = one_line($values['name']);
$values['email'] = one_line($values['email'], 254);

if ($values['name'] === '') {
    fail(422, 'Please enter your name.');
}
if (!filter_var($values['email'], FILTER_VALIDATE_EMAIL)) {
    fail(422, 'Please enter a valid email address.');
}

// Instant Booking has no payment step yet — flag it for the team.
$teamValues = $values;
if ($formType === 'tour-bus-booking' && $values['bookingType'] === 'Instant Booking') {
    $teamValues['bookingType'] = "Instant Booking\n(No payment taken online — follow up as a quote.)";
}

$pageUrl = clean_text($_POST['page_url'] ?? '', 500);
if (!preg_match('#^https?://#i', $pageUrl)) {
    $pageUrl = '';
}
$pageTitle = one_line(clean_text($_POST['page_title'] ?? '', 200), 200);
$submittedAt = date('M j, Y \a\t g:i A T');

list($attachments, $fileSummary) = collect_attachments();

// --- Config checks ----------------------------------------------------------
$apiKey = isset($config['sendgrid_api_key']) ? trim((string) $config['sendgrid_api_key']) : '';
$fromEmail = isset($config['from_email']) ? trim((string) $config['from_email']) : '';
$fromName = isset($config['from_name']) ? (string) $config['from_name'] : 'WAYGGO Charters';
if (($apiKey === '' && empty($config['dry_run_dir'])) || !filter_var($fromEmail, FILTER_VALIDATE_EMAIL)) {
    fail(500, GENERIC_ERROR, 'Config is missing sendgrid_api_key or a valid from_email.');
}

$seen = [];
$teamTo = address_list($config['team_to'] ?? [], $seen);
$teamCc = address_list($config['team_cc'] ?? [], $seen);
$teamBcc = address_list($config['team_bcc'] ?? [], $seen);
if (!$teamTo) {
    fail(500, GENERIC_ERROR, 'Config has no valid team_to address.');
}

$firstName = explode(' ', $values['name'])[0];
$tracking = [
    'click_tracking' => ['enable' => false, 'enable_text' => false],
    'open_tracking'  => ['enable' => false],
];

// --- 1. Lead email to the team ---------------------------------------------
$teamRows = field_rows($form['fields'], $teamValues);
$subjectExtra = '';
if (!empty($values['tourBus'])) {
    $subjectExtra = ' — ' . one_line($values['tourBus'], 80);
}
$teamSubject = 'New ' . $form['label'] . ': ' . $values['name'] . $subjectExtra . ' [' . $ref . ']';

$replySubject = 'Re: Your WAYGGO Charters request (' . $ref . ')';
$sourceHtml = $pageUrl !== ''
    ? '<a href="' . e($pageUrl) . '" style="color:' . C_MUTED . ';">' . e($pageTitle !== '' ? $pageTitle : $pageUrl) . '</a>'
    : 'Website';

$teamInner =
    '<span style="display:inline-block;background:' . C_YELLOW . ';color:' . C_NAVY . ';font-size:11px;font-weight:800;letter-spacing:1px;text-transform:uppercase;padding:5px 12px;border-radius:999px;">' . e($form['label']) . '</span>'
    . '<h1 style="margin:16px 0 6px;font-size:24px;line-height:30px;color:' . C_NAVY . ';">New request from ' . e($values['name']) . '</h1>'
    . '<p style="margin:0;font-size:13px;color:' . C_MUTED . ';">' . e($submittedAt) . ' &middot; Ref ' . e($ref) . '</p>'
    . button('mailto:' . $values['email'] . '?subject=' . rawurlencode($replySubject), 'Reply to ' . $firstName)
    . section_title('Request details')
    . details_table($teamRows)
    . attachments_html($fileSummary, 'These files are attached to this email.')
    . '<p style="margin:28px 0 0;padding-top:16px;border-top:1px solid ' . C_LINE . ';font-size:12px;line-height:18px;color:' . C_MUTED . ';">'
    . 'Submitted from: ' . $sourceHtml . '<br>IP: ' . e(client_ip()) . '</p>';

$teamText = 'New ' . $form['label'] . "\n"
    . $submittedAt . ' · Ref ' . $ref . "\n\n"
    . rows_as_text($teamRows) . "\n\n"
    . ($fileSummary ? 'Attachments: ' . implode(', ', array_column($fileSummary, 'name')) . "\n\n" : '')
    . 'Submitted from: ' . ($pageUrl !== '' ? $pageUrl : 'Website') . "\n"
    . 'IP: ' . client_ip() . "\n";

$teamPersonalization = ['to' => $teamTo];
if ($teamCc) {
    $teamPersonalization['cc'] = $teamCc;
}
if ($teamBcc) {
    $teamPersonalization['bcc'] = $teamBcc;
}

$teamPayload = [
    'personalizations' => [$teamPersonalization],
    'from'     => ['email' => $fromEmail, 'name' => $fromName . ' Website'],
    'reply_to' => ['email' => $values['email'], 'name' => $values['name']],
    'subject'  => $teamSubject,
    'content'  => [
        ['type' => 'text/plain', 'value' => $teamText],
        ['type' => 'text/html', 'value' => email_shell($values['name'] . ' · ' . $form['label'], $teamInner, 'WAYGGO Charters &middot; Website lead notification')],
    ],
    'tracking_settings' => $tracking,
];
if ($attachments) {
    $teamPayload['attachments'] = $attachments;
}

if (!sendgrid_send($config, $teamPayload)) {
    fail(502, GENERIC_ERROR);
}

// --- 2. Confirmation email to the customer ---------------------------------
// The team already has the lead, so a failure here is only logged.
// The customer already sees their full addresses; the city / state lines are for the team.
$customerFields = array_filter($form['fields'], function ($key) {
    return substr($key, -4) !== 'Area';
}, ARRAY_FILTER_USE_KEY);
$customerRows = field_rows($customerFields, $values);
$replyTo = isset($config['customer_reply_to']) ? trim((string) $config['customer_reply_to']) : '';
$customerInner =
    '<h1 style="margin:0 0 12px;font-size:24px;line-height:30px;color:' . C_NAVY . ';">Thank you, ' . e($firstName) . '. We have received your request.</h1>'
    . '<p style="margin:0 0 12px;font-size:15px;line-height:24px;color:' . C_TEXT . ';">Our reservation team is working on it, and you will receive a quote shortly.</p>'
    . '<p style="margin:0;font-size:15px;line-height:24px;color:' . C_TEXT . ';">If there are any updates to your itinerary, just reply to this email.</p>'
    . '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0 0;background:#F9F7F2;border-radius:12px;"><tr>'
    . '<td style="padding:16px 20px;font-size:13px;color:' . C_MUTED . ';">Your reference number<br>'
    . '<span style="font-size:20px;font-weight:800;letter-spacing:1px;color:' . C_NAVY . ';">' . e($ref) . '</span></td></tr></table>'
    . section_title('What you sent us')
    . details_table($customerRows)
    . attachments_html($fileSummary, 'We received these files with your request.')
    // Sign-off
    . '<p style="margin:32px 0 0;font-size:15px;line-height:24px;color:' . C_TEXT . ';">'
    . 'Best regards,<br>'
    . '<strong style="color:' . C_NAVY . ';">Reservation Team</strong><br>'
    . 'WAYGGO Charters<br>'
    . '<a href="mailto:info@wayggocharters.com" style="color:' . C_NAVY . ';">info@wayggocharters.com</a><br>'
    . '<a href="https://wayggocharters.com/" style="color:' . C_NAVY . ';">wayggocharters.com</a></p>';

$customerFooter = 'WAYGGO Charters &middot; Reliable bus transportation rental across the USA &amp; Canada<br>'
    . '<a href="https://wayggocharters.com/" style="color:' . C_MUTED . ';">wayggocharters.com</a><br><br>'
    . 'You\'re receiving this email because you submitted a request on our website.';

$customerText = 'Thank you, ' . $firstName . ". We have received your request.\n\n"
    . "Our reservation team is working on it, and you will receive a quote shortly.\n"
    . "If there are any updates to your itinerary, just reply to this email.\n\n"
    . 'Your reference number: ' . $ref . "\n\n"
    . "WHAT YOU SENT US\n\n" . rows_as_text($customerRows) . "\n\n"
    . ($fileSummary ? 'Attachments: ' . implode(', ', array_column($fileSummary, 'name')) . "\n\n" : '')
    . "Best regards,\nReservation Team\nWAYGGO Charters\ninfo@wayggocharters.com\nhttps://wayggocharters.com/\n";

$customerPayload = [
    'personalizations' => [['to' => [['email' => $values['email'], 'name' => $values['name']]]]],
    'from'    => ['email' => $fromEmail, 'name' => $fromName],
    'subject' => 'We have received your request — WAYGGO Charters (' . $ref . ')',
    'content' => [
        ['type' => 'text/plain', 'value' => $customerText],
        ['type' => 'text/html', 'value' => email_shell('Our reservation team is working on your request. Ref ' . $ref, $customerInner, $customerFooter)],
    ],
    'tracking_settings' => $tracking,
];
if (filter_var($replyTo, FILTER_VALIDATE_EMAIL)) {
    $customerPayload['reply_to'] = ['email' => $replyTo, 'name' => $fromName];
}

if (!sendgrid_send($config, $customerPayload)) {
    error_log('[wayggo-form] Customer confirmation failed for ' . $ref);
}

respond(200, ['ok' => true, 'ref' => $ref]);
