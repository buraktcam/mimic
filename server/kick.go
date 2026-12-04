// Kick entegrasyonu: Kick'in herkese açık sohbet WebSocket'ini (Pusher) dinler,
// olayları ayrıştırır ve ayarlardaki eşleşmelere göre karaktere tepki gönderir.
// Resmi olmayan bir yoldur; Kick altyapısını değiştirirse güncelleme gerekebilir.
package main

import (
	"bufio"
	"context"
	"crypto/rand"
	"crypto/tls"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"
)

// Kick, Pusher anahtarını Ekim 2026'da değiştirdi ve artık anahtarı
// web.kick.com/api/v1/realtime/connection üzerinden dağıtıyor. Her bağlantıda
// oradan güncel anahtar istenir; ulaşılamazsa bilinen son anahtar kullanılır.
// -pusher bayrağı verilirse (test) doğrudan o adres kullanılır.
var pusherURL = ""

const (
	fallbackPusherKey     = "34bf7a0ff419a2a775b9"
	fallbackPusherCluster = "us2"
)

var (
	pusherMu       sync.Mutex
	pusherCached   string
	reKeyLabel     = regexp.MustCompile(`^[A-Za-z0-9]{8,64}$`)
	reClusterLabel = regexp.MustCompile(`^[a-z0-9-]{2,20}$`)
)

func buildPusherURL(key, cluster string) string {
	return "wss://ws-" + cluster + ".pusher.com/app/" + key + "?protocol=7&client=js&version=8.4.0&flash=false"
}

// findCreds yanıt içinde app_key / cluster alanlarını nerede olursa olsun bulur
func findCreds(v any) (key, cluster string) {
	switch t := v.(type) {
	case map[string]any:
		if k, ok := t["app_key"].(string); ok {
			c, _ := t["cluster"].(string)
			return k, c
		}
		for _, x := range t {
			if k, c := findCreds(x); k != "" {
				return k, c
			}
		}
	case []any:
		for _, x := range t {
			if k, c := findCreds(x); k != "" {
				return k, c
			}
		}
	}
	return "", ""
}

func fetchPusherURL(ctx context.Context) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, "POST", "https://web.kick.com/api/v1/realtime/connection",
		strings.NewReader(`{"accepted_providers":["pusher"]}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Origin", "https://kick.com")
	req.Header.Set("Referer", "https://kick.com/")
	req.Header.Set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
	if resp.StatusCode != 200 {
		return "", fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	var v any
	if err := json.Unmarshal(body, &v); err != nil {
		return "", err
	}
	key, cluster := findCreds(v)
	if cluster == "" {
		cluster = "us2"
	}
	if !reKeyLabel.MatchString(key) || !reClusterLabel.MatchString(cluster) {
		return "", errors.New("yanıtta geçerli anahtar yok")
	}
	return buildPusherURL(key, cluster), nil
}

// currentPusherURL: test adresi > önbellek > Kick'ten sor > bilinen son anahtar
func currentPusherURL(ctx context.Context, refresh bool) string {
	if pusherURL != "" {
		return pusherURL
	}
	pusherMu.Lock()
	cached := pusherCached
	pusherMu.Unlock()
	if cached != "" && !refresh {
		return cached
	}
	u, err := fetchPusherURL(ctx)
	if err != nil {
		log.Println("kick: güncel anahtar alınamadı (", err, "), kayıtlı anahtar kullanılıyor")
		u = buildPusherURL(fallbackPusherKey, fallbackPusherCluster)
		if cached != "" && !refresh {
			u = cached
		}
	} else {
		log.Println("kick: anahtar alındı:", u)
	}
	pusherMu.Lock()
	pusherCached = u
	pusherMu.Unlock()
	return u
}

// ---------------------------------------------------------------- ayarlar

type Reaction struct {
	Expression string  `json:"expression"`
	Action     string  `json:"action"`
	Motion     string  `json:"motion"`
	Duration   float64 `json:"duration"`
	Throw      string  `json:"throw"`      // nesne kimliği ya da "*" (rastgele)
	ThrowCount int     `json:"throwCount"` // yağmur için adet
}

func (r Reaction) empty() bool {
	return r.Expression == "" && r.Action == "" && r.Motion == "" && r.Throw == ""
}

type Command struct {
	Cmd      string   `json:"cmd"`
	Reaction Reaction `json:"reaction"`
}

type KickCfg struct {
	Enabled        bool                `json:"enabled"`
	Channel        string              `json:"channel"`
	ChatroomID     int64               `json:"chatroomId"`
	ChannelID      int64               `json:"channelId"`
	BotName        string              `json:"botName"`
	FollowPattern  string              `json:"followPattern"`
	MergeWindow    float64             `json:"mergeWindow"`
	Events         map[string]Reaction `json:"events"`
	Commands       []Command           `json:"commands"`
	CooldownGlobal float64             `json:"cooldownGlobal"`
	CooldownUser   float64             `json:"cooldownUser"`
}

func parseKickCfg(settings []byte) KickCfg {
	var s struct {
		Kick KickCfg `json:"kick"`
	}
	s.Kick = KickCfg{BotName: "BotRix", FollowPattern: "follow|takip", MergeWindow: 4, CooldownGlobal: 30, CooldownUser: 60}
	_ = json.Unmarshal(settings, &s)
	k := s.Kick
	if k.BotName == "" {
		k.BotName = "BotRix"
	}
	if k.FollowPattern == "" {
		k.FollowPattern = "follow|takip"
	}
	if k.MergeWindow <= 0 {
		k.MergeWindow = 4
	}
	return k
}

// ---------------------------------------------------------------- yönetici

type kickEvent struct {
	Time   int64  `json:"t"`
	Kind   string `json:"kind"` // chat, command, follow, sub, gift, kicks, host, other
	User   string `json:"user,omitempty"`
	Text   string `json:"text,omitempty"`
	Count  int    `json:"count,omitempty"`
	Result string `json:"result,omitempty"`
}

type kickManager struct {
	mu        sync.Mutex
	cfg       KickCfg
	throw     ThrowCfg
	followRe  *regexp.Regexp
	cancel    context.CancelFunc
	connKey   string
	state     string // off, connecting, connected, error
	errMsg    string
	recent    []kickEvent
	lastReact map[string]time.Time
	lastCmd   map[string]time.Time
	lastUser  map[string]time.Time
	fails     int       // art arda başarısız bağlantı
	downSince time.Time // ilk başarısızlık zamanı
	okAt      time.Time // sohbete son başarılı abone olma
	cause     string    // key, channel, network, blocked, unknown
}

var K = &kickManager{state: "off", lastReact: map[string]time.Time{}, lastCmd: map[string]time.Time{}, lastUser: map[string]time.Time{}}

func (k *kickManager) apply(settings []byte) {
	cfg := parseKickCfg(settings)
	k.mu.Lock()
	k.cfg = cfg
	k.throw = parseThrowCfg(settings)
	re, err := regexp.Compile("(?i)" + cfg.FollowPattern)
	if err != nil {
		re = regexp.MustCompile("(?i)follow|takip")
	}
	k.followRe = re
	key := ""
	if cfg.Enabled && cfg.ChatroomID > 0 {
		key = fmt.Sprintf("%d/%d", cfg.ChatroomID, cfg.ChannelID)
	}
	if key == k.connKey {
		k.mu.Unlock()
		return
	}
	if k.cancel != nil {
		k.cancel()
		k.cancel = nil
	}
	k.connKey = key
	if key == "" {
		k.state, k.errMsg = "off", ""
		if cfg.Enabled {
			k.state, k.errMsg = "error", "Sohbet odası numarası yok. Kanal adını yazıp \"Bul\"a bas."
		}
		k.mu.Unlock()
		k.publishStatus()
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	k.cancel = cancel
	k.fails, k.downSince, k.cause, k.okAt = 0, time.Time{}, "", time.Time{}
	k.mu.Unlock()
	go k.run(ctx, cfg.ChatroomID, cfg.ChannelID)
}

func (k *kickManager) setState(st, msg string) {
	k.mu.Lock()
	k.state, k.errMsg = st, msg
	k.mu.Unlock()
	k.publishStatus()
}

func (k *kickManager) statusJSON() []byte {
	k.mu.Lock()
	defer k.mu.Unlock()
	m := map[string]any{"type": "kick", "state": k.state, "error": k.errMsg, "recent": k.recent, "fails": k.fails, "cause": k.cause}
	if !k.downSince.IsZero() {
		m["since"] = k.downSince.UnixMilli()
	}
	return mustJSON(m)
}

func (k *kickManager) publishStatus() { H.send("settings", k.statusJSON()) }

func (k *kickManager) addEvent(e kickEvent) {
	e.Time = time.Now().UnixMilli()
	k.mu.Lock()
	k.recent = append(k.recent, e)
	if len(k.recent) > 40 {
		k.recent = k.recent[len(k.recent)-40:]
	}
	k.mu.Unlock()
	H.send("settings", mustJSON(map[string]any{"type": "kickEvent", "event": e}))
}

// ---------------------------------------------------------------- bağlantı döngüsü

func (k *kickManager) run(ctx context.Context, chatroom, channel int64) {
	backoff := 2 * time.Second
	refresh := false
	for ctx.Err() == nil {
		k.setState("connecting", "")
		err := k.session(ctx, currentPusherURL(ctx, refresh), chatroom, channel)
		refresh = err != nil && strings.Contains(err.Error(), "4001")
		if ctx.Err() != nil {
			return
		}
		msg := "bağlantı koptu"
		if err != nil {
			msg = err.Error()
		}
		log.Println("kick:", msg)
		k.mu.Lock()
		if !k.okAt.IsZero() && time.Since(k.okAt) > 60*time.Second {
			// uzun süre sorunsuz çalıştıktan sonra kopma: sayaçları sıfırla
			k.fails, backoff, k.downSince = 0, 2*time.Second, time.Time{}
		}
		k.okAt = time.Time{}
		k.fails++
		if k.downSince.IsZero() {
			k.downSince = time.Now()
		}
		k.cause = classifyKickErr(msg)
		k.mu.Unlock()
		k.setState("error", "Kick bağlantısı: "+msg+" (yeniden deneniyor)")
		select {
		case <-ctx.Done():
			return
		case <-time.After(backoff):
		}
		if backoff < 30*time.Second {
			backoff *= 2
		}
	}
}

type pusherMsg struct {
	Event   string          `json:"event"`
	Channel string          `json:"channel"`
	Data    json.RawMessage `json:"data"`
}

func (k *kickManager) session(ctx context.Context, wsURL string, chatroom, channel int64) error {
	ws, err := wsDial(ctx, wsURL)
	if err != nil {
		return err
	}
	defer ws.Close()
	go func() { <-ctx.Done(); ws.Close() }()

	sub := func(ch string) error {
		return ws.WriteText(mustJSON(map[string]any{"event": "pusher:subscribe", "data": map[string]string{"auth": "", "channel": ch}}))
	}
	subscribed := false
	// bağlandıktan sonra sohbet odasına giremezsek (yanlış numara ya da değişen altyapı) oturumu bitir
	subOK := make(chan struct{})
	subErr := make(chan error, 1)
	go func() {
		select {
		case <-subOK:
		case <-ctx.Done():
		case <-time.After(20 * time.Second):
			subErr <- errors.New("sohbet odasına abone olunamadı")
			ws.Close()
		}
	}()
	subDone := false
	lastMsg := time.Now()
	// Sessiz bağlantıyı canlı tut
	go func() {
		t := time.NewTicker(60 * time.Second)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				if time.Since(lastMsg) > 150*time.Second {
					ws.Close()
					return
				}
				_ = ws.WriteText([]byte(`{"event":"pusher:ping","data":{}}`))
			}
		}
	}()
	for {
		b, err := ws.ReadMessage()
		if err != nil {
			select {
			case e := <-subErr:
				return e
			default:
			}
			return err
		}
		lastMsg = time.Now()
		var m pusherMsg
		if json.Unmarshal(b, &m) != nil {
			continue
		}
		switch m.Event {
		case "pusher:connection_established":
			if !subscribed {
				subscribed = true
				if err := sub(fmt.Sprintf("chatrooms.%d.v2", chatroom)); err != nil {
					return err
				}
				_ = sub(fmt.Sprintf("chatrooms.%d", chatroom))
				if channel > 0 {
					_ = sub(fmt.Sprintf("channel.%d", channel))
				}
			}
		case "pusher_internal:subscription_succeeded":
			if strings.HasSuffix(m.Channel, ".v2") {
				if !subDone {
					subDone = true
					close(subOK)
				}
				k.mu.Lock()
				k.okAt, k.fails, k.downSince, k.cause = time.Now(), 0, time.Time{}, ""
				k.mu.Unlock()
				k.setState("connected", "")
			}
		case "pusher:ping":
			_ = ws.WriteText([]byte(`{"event":"pusher:pong","data":{}}`))
		case "pusher:pong":
		case "pusher:error":
			return errors.New("Kick sunucusu hata döndürdü: " + string(m.Data))
		default:
			k.handle(m)
		}
	}
}

// Pusher veriyi çoğunlukla metin içinde JSON olarak gönderir
func decodeData(raw json.RawMessage) map[string]any {
	var s string
	if json.Unmarshal(raw, &s) == nil {
		raw = json.RawMessage(s)
	}
	var m map[string]any
	_ = json.Unmarshal(raw, &m)
	return m
}

func str(m map[string]any, path ...string) string {
	var cur any = m
	for _, p := range path {
		mm, ok := cur.(map[string]any)
		if !ok {
			return ""
		}
		cur = mm[p]
	}
	switch v := cur.(type) {
	case string:
		return v
	case float64:
		return fmt.Sprintf("%v", v)
	}
	return ""
}

func num(m map[string]any, path ...string) int {
	var cur any = m
	for _, p := range path {
		mm, ok := cur.(map[string]any)
		if !ok {
			return 0
		}
		cur = mm[p]
	}
	if f, ok := cur.(float64); ok {
		return int(f)
	}
	return 0
}

// İç içe yapıda ilk eşleşen anahtarı bul (Kicks gibi şekli tam bilinmeyen olaylar için)
func findKey(v any, key string) any {
	switch t := v.(type) {
	case map[string]any:
		if x, ok := t[key]; ok {
			return x
		}
		for _, c := range t {
			if r := findKey(c, key); r != nil {
				return r
			}
		}
	case []any:
		for _, c := range t {
			if r := findKey(c, key); r != nil {
				return r
			}
		}
	}
	return nil
}

var mentionRe = regexp.MustCompile(`@([A-Za-z0-9_]+)`)

func (k *kickManager) handle(m pusherMsg) {
	ev := strings.TrimPrefix(m.Event, `App\Events\`)
	d := decodeData(m.Data)
	switch {
	case ev == "ChatMessageEvent":
		user := str(d, "sender", "username")
		text := strings.TrimSpace(str(d, "content"))
		isBroadcaster := false
		if badges, ok := findKey(d["sender"], "badges").([]any); ok {
			for _, b := range badges {
				if bm, ok := b.(map[string]any); ok && bm["type"] == "broadcaster" {
					isBroadcaster = true
				}
			}
		}
		k.onChat(user, text, isBroadcaster)
	case ev == "SubscriptionEvent":
		k.fire("sub", kickEvent{Kind: "sub", User: str(d, "username"), Count: num(d, "months")})
	case ev == "GiftedSubscriptionsEvent":
		n := 1
		if arr, ok := d["gifted_usernames"].([]any); ok && len(arr) > 0 {
			n = len(arr)
		}
		k.fire("gift", kickEvent{Kind: "gift", User: str(d, "gifter_username"), Count: n})
	case ev == "StreamHostEvent":
		k.fire("host", kickEvent{Kind: "host", User: str(d, "host_username"), Count: num(d, "number_viewers")})
	case ev == "FollowersUpdated":
		if f, ok := d["followed"].(bool); ok && !f {
			return // takipten çıkma
		}
		k.fire("follow", kickEvent{Kind: "follow", User: str(d, "username")})
	case strings.Contains(strings.ToLower(ev), "kicks"):
		user, _ := findKey(d, "username").(string)
		amt := 0
		if f, ok := findKey(d, "amount").(float64); ok {
			amt = int(f)
		}
		k.fire("kicks", kickEvent{Kind: "kicks", User: user, Count: amt})
	case strings.HasPrefix(m.Event, "pusher"):
	default:
		k.addEvent(kickEvent{Kind: "other", Text: ev})
	}
}

func (k *kickManager) onChat(user, text string, broadcaster bool) {
	k.mu.Lock()
	cfg, re := k.cfg, k.followRe
	k.mu.Unlock()

	// Botrix takip mesajı
	if strings.EqualFold(user, cfg.BotName) && re != nil && re.MatchString(text) {
		who := ""
		if mm := mentionRe.FindStringSubmatch(text); mm != nil {
			who = mm[1]
		}
		k.fire("follow", kickEvent{Kind: "follow", User: who, Text: "(" + cfg.BotName + ")"})
		return
	}
	// Fırlatma komutu
	if strings.HasPrefix(text, "!") && k.onThrowCmd(user, text, broadcaster) {
		return
	}
	// Komut
	if strings.HasPrefix(text, "!") {
		word := strings.ToLower(strings.Fields(text)[0])
		for _, c := range cfg.Commands {
			if strings.ToLower(strings.TrimSpace(c.Cmd)) != word || c.Reaction.empty() {
				continue
			}
			e := kickEvent{Kind: "command", User: user, Text: word}
			now := time.Now()
			k.mu.Lock()
			gk, uk := word, word+"|"+strings.ToLower(user)
			wait := ""
			if !broadcaster {
				if t, ok := k.lastCmd[gk]; ok && now.Sub(t) < time.Duration(cfg.CooldownGlobal*float64(time.Second)) {
					wait = fmt.Sprintf("bekleme süresi (%d sn kaldı)", int(time.Duration(cfg.CooldownGlobal*float64(time.Second))-now.Sub(t))/int(time.Second)+1)
				} else if t, ok := k.lastUser[uk]; ok && now.Sub(t) < time.Duration(cfg.CooldownUser*float64(time.Second)) {
					wait = "kişi başı bekleme süresi"
				}
			}
			if wait == "" {
				k.lastCmd[gk], k.lastUser[uk] = now, now
			}
			k.mu.Unlock()
			if wait != "" {
				e.Result = "yok sayıldı: " + wait
				k.addEvent(e)
				return
			}
			e.Result = k.react("cmd:"+word, c.Reaction, 0, user) // komutları bekleme süreleri yönetir
			k.addEvent(e)
			return
		}
	}
}

// fire: olay tipine bağlı tepkiyi çalıştırır ve kaydeder
func (k *kickManager) fire(kind string, e kickEvent) {
	k.mu.Lock()
	cfg := k.cfg
	k.mu.Unlock()
	r, ok := cfg.Events[kind]
	if !ok || r.empty() {
		e.Result = "tepki atanmamış"
	} else {
		e.Result = k.react("ev:"+kind, r, cfg.MergeWindow, e.User)
	}
	k.addEvent(e)
}

// react: karaktere tetikleyicileri gönderir. Aynı tür olay kısa süre içinde
// tekrar gelirse birleştirir: ifade süresi uzar, hareket/aksiyon tekrarlanmaz.
func (k *kickManager) react(key string, r Reaction, window float64, user string) string {
	now := time.Now()
	k.mu.Lock()
	last, seen := k.lastReact[key]
	k.lastReact[key] = now
	k.mu.Unlock()
	merged := seen && now.Sub(last) < time.Duration(window*float64(time.Second))
	dur := r.Duration
	if dur <= 0 {
		dur = 3
	}
	parts := []string{}
	send := func(kind, id string) {
		H.send("", []byte(`{"type":"trigger","trigger":`+string(mustJSON(map[string]any{"kind": kind, "id": id, "opts": map[string]any{"duration": dur}}))+`}`))
		parts = append(parts, kind+":"+id)
	}
	if r.Expression != "" {
		send("expression", r.Expression)
	}
	if !merged {
		if r.Action != "" {
			send("action", r.Action)
		}
		if r.Motion != "" {
			send("motion", r.Motion)
		}
	}
	if r.Throw != "" {
		k.mu.Lock()
		tc := k.throw
		k.mu.Unlock()
		n := r.ThrowCount
		if n <= 0 {
			n = 12
		}
		if merged {
			n = (n + 2) / 3
		}
		id := r.Throw
		if it, ok := tc.find(r.Throw); ok && r.Throw != "*" {
			id = it.ID
		}
		sendThrow(id, n, user)
		parts = append(parts, fmt.Sprintf("fırlatma:%s×%d", id, n))
	}
	res := "tepki: " + strings.Join(parts, ", ")
	if merged {
		res += " (birleştirildi)"
	}
	return res
}

// ---------------------------------------------------------------- sohbet odası bulma

func lookupChannel(slug string) (chatroom, channel int64, err error) {
	slug = strings.ToLower(strings.TrimSpace(strings.TrimPrefix(strings.TrimPrefix(slug, "https://kick.com/"), "kick.com/")))
	if slug == "" {
		return 0, 0, errors.New("kanal adı boş")
	}
	req, _ := http.NewRequest("GET", "https://kick.com/api/v2/channels/"+url.PathEscape(slug), nil)
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36")
	cl := http.Client{Timeout: 10 * time.Second}
	resp, err := cl.Do(req)
	if err != nil {
		return 0, 0, err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	if resp.StatusCode == 404 {
		return 0, 0, errors.New("kanal bulunamadı")
	}
	if resp.StatusCode != 200 {
		return 0, 0, fmt.Errorf("Kick yanıt vermedi (HTTP %d, muhtemelen Cloudflare koruması)", resp.StatusCode)
	}
	return parseChannelJSON(body)
}

func parseChannelJSON(body []byte) (chatroom, channel int64, err error) {
	var d struct {
		ID       int64 `json:"id"`
		Chatroom struct {
			ID        int64 `json:"id"`
			ChannelID int64 `json:"channel_id"`
		} `json:"chatroom"`
	}
	if err := json.Unmarshal(body, &d); err != nil || d.Chatroom.ID == 0 {
		return 0, 0, errors.New("yanıtta sohbet odası numarası yok")
	}
	ch := d.Chatroom.ChannelID
	if ch == 0 {
		ch = d.ID
	}
	return d.Chatroom.ID, ch, nil
}

// ---------------------------------------------------------------- minimal WebSocket istemcisi (RFC 6455)

type wsConn struct {
	c    net.Conn
	r    *bufio.Reader
	wmu  sync.Mutex
	once sync.Once
}

func wsDial(ctx context.Context, raw string) (*wsConn, error) {
	u, err := url.Parse(raw)
	if err != nil {
		return nil, err
	}
	host := u.Host
	d := &net.Dialer{Timeout: 10 * time.Second}
	var c net.Conn
	switch u.Scheme {
	case "wss":
		if !strings.Contains(host, ":") {
			host += ":443"
		}
		c, err = tls.DialWithDialer(d, "tcp", host, &tls.Config{ServerName: u.Hostname()})
	case "ws":
		if !strings.Contains(host, ":") {
			host += ":80"
		}
		c, err = d.DialContext(ctx, "tcp", host)
	default:
		return nil, errors.New("desteklenmeyen adres")
	}
	if err != nil {
		return nil, err
	}
	kb := make([]byte, 16)
	rand.Read(kb)
	key := base64.StdEncoding.EncodeToString(kb)
	path := u.RequestURI()
	req := "GET " + path + " HTTP/1.1\r\nHost: " + u.Host + "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
		"Sec-WebSocket-Key: " + key + "\r\nSec-WebSocket-Version: 13\r\nOrigin: https://kick.com\r\n" +
		"User-Agent: Mozilla/5.0 mimic\r\n\r\n"
	c.SetDeadline(time.Now().Add(15 * time.Second))
	if _, err := io.WriteString(c, req); err != nil {
		c.Close()
		return nil, err
	}
	br := bufio.NewReader(c)
	resp, err := http.ReadResponse(br, &http.Request{Method: "GET"})
	if err != nil {
		c.Close()
		return nil, err
	}
	if resp.StatusCode != 101 {
		c.Close()
		return nil, fmt.Errorf("WebSocket el sıkışması başarısız (HTTP %d)", resp.StatusCode)
	}
	c.SetDeadline(time.Time{})
	return &wsConn{c: c, r: br}, nil
}

func (w *wsConn) Close() { w.once.Do(func() { w.c.Close() }) }

func (w *wsConn) writeFrame(op byte, p []byte) error {
	w.wmu.Lock()
	defer w.wmu.Unlock()
	hdr := []byte{0x80 | op}
	n := len(p)
	switch {
	case n < 126:
		hdr = append(hdr, 0x80|byte(n))
	case n < 65536:
		hdr = append(hdr, 0x80|126, byte(n>>8), byte(n))
	default:
		hdr = append(hdr, 0x80|127)
		var b [8]byte
		binary.BigEndian.PutUint64(b[:], uint64(n))
		hdr = append(hdr, b[:]...)
	}
	mask := make([]byte, 4)
	rand.Read(mask)
	hdr = append(hdr, mask...)
	out := make([]byte, n)
	for i := range p {
		out[i] = p[i] ^ mask[i%4]
	}
	w.c.SetWriteDeadline(time.Now().Add(10 * time.Second))
	if _, err := w.c.Write(append(hdr, out...)); err != nil {
		return err
	}
	return nil
}

func (w *wsConn) WriteText(p []byte) error { return w.writeFrame(1, p) }

func (w *wsConn) ReadMessage() ([]byte, error) {
	var msg []byte
	for {
		var h [2]byte
		if _, err := io.ReadFull(w.r, h[:]); err != nil {
			return nil, err
		}
		fin, op := h[0]&0x80 != 0, h[0]&0x0F
		masked := h[1]&0x80 != 0
		n := uint64(h[1] & 0x7F)
		switch n {
		case 126:
			var b [2]byte
			if _, err := io.ReadFull(w.r, b[:]); err != nil {
				return nil, err
			}
			n = uint64(binary.BigEndian.Uint16(b[:]))
		case 127:
			var b [8]byte
			if _, err := io.ReadFull(w.r, b[:]); err != nil {
				return nil, err
			}
			n = binary.BigEndian.Uint64(b[:])
		}
		if n > 16<<20 {
			return nil, errors.New("çok büyük WebSocket mesajı")
		}
		var mk [4]byte
		if masked {
			if _, err := io.ReadFull(w.r, mk[:]); err != nil {
				return nil, err
			}
		}
		p := make([]byte, n)
		if _, err := io.ReadFull(w.r, p); err != nil {
			return nil, err
		}
		if masked {
			for i := range p {
				p[i] ^= mk[i%4]
			}
		}
		switch op {
		case 8:
			return nil, errors.New("sunucu bağlantıyı kapattı")
		case 9:
			_ = w.writeFrame(10, p)
			continue
		case 10:
			continue
		case 0, 1, 2:
			msg = append(msg, p...)
			if fin {
				return msg, nil
			}
		}
	}
}

// classifyKickErr: hatayı kullanıcıya anlatılabilir bir nedene çevirir
func classifyKickErr(msg string) string {
	m := strings.ToLower(msg)
	switch {
	case strings.Contains(m, "4001") || strings.Contains(m, "app key") || strings.Contains(m, "cluster"):
		return "key"
	case strings.Contains(m, "abone olunamadı") || strings.Contains(m, "4009") || strings.Contains(m, "subscription"):
		return "channel"
	case strings.Contains(m, "no such host") || strings.Contains(m, "timeout") || strings.Contains(m, "connection refused") ||
		strings.Contains(m, "network is unreachable") || strings.Contains(m, "i/o timeout") || strings.Contains(m, "dial"):
		return "network"
	case strings.Contains(m, "http 4") || strings.Contains(m, "403") || strings.Contains(m, "forbidden"):
		return "blocked"
	}
	return "unknown"
}
