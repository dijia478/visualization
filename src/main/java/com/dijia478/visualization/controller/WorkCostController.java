package com.dijia478.visualization.controller;

import com.dijia478.visualization.bean.WorkCostDataDTO;
import com.dijia478.visualization.bean.WorkCostRankingVO;
import com.dijia478.visualization.service.WorkCostService;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseCookie;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.CookieValue;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import javax.servlet.http.Cookie;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.time.Duration;
import java.util.Base64;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * 工作性价比
 *
 * @author dijia478
 * @date 2023/09/26
 */
@RestController
public class WorkCostController {

    private static final String SAVE_PATH = "/workCost/save";
    private static final String VISITOR_COOKIE = "wc_id";
    private static final String PREPARED_HEADER = "X-WorkCost-Prepared";
    private static final Duration COOKIE_LIFETIME = Duration.ofDays(365);
    /** 16 字节的无填充 Base64URL 编码，最后一个字符仅包含两位数据。 */
    private static final Pattern VISITOR_ID = Pattern.compile("[A-Za-z0-9_-]{21}[AQgw]");

    private final WorkCostService workCostService;

    public WorkCostController(WorkCostService workCostService) {
        this.workCostService = workCostService;
    }

    /** 用户确认后先接收浏览器标识，此请求不产生榜单记录。 */
    @PostMapping(value = SAVE_PATH + "/visitor", headers = "Sec-Fetch-Site!=cross-site")
    public Boolean prepareVisitor(@CookieValue(value = VISITOR_COOKIE, required = false) Cookie cookie,
        HttpServletRequest request, HttpServletResponse response) {
        if (!hasVisitor(cookie)) {
            setVisitor(newVisitorId(), request, response);
        }
        return Boolean.TRUE;
    }

    /** 沿用浏览器标识覆盖成绩，写入成功后续期。 */
    @PostMapping(value = SAVE_PATH, consumes = MediaType.APPLICATION_JSON_VALUE,
        headers = "Sec-Fetch-Site!=cross-site")
    public WorkCostRankingVO save(@RequestBody @Validated WorkCostDataDTO data,
        @CookieValue(value = VISITOR_COOKIE, required = false) Cookie cookie, HttpServletRequest request,
        HttpServletResponse response) throws IOException {
        boolean known = hasVisitor(cookie);
        // 新页面必须带回已发放的 Cookie。浏览器拒收时不能每次重试都新增记录。
        if (!known && request.getHeader(PREPARED_HEADER) != null) {
            response.setStatus(HttpStatus.PRECONDITION_REQUIRED.value());
            return null;
        }
        // 兼容仍在使用单次提交的旧页面。
        String visitorId = known ? cookie.getValue() : newVisitorId();
        WorkCostRankingVO ranking = workCostService.save(visitorId, data);
        setVisitor(visitorId, request, response);
        return ranking;
    }

    /** 判断是否可以沿用当前浏览器标识。 */
    private boolean hasVisitor(Cookie cookie) {
        return cookie != null && cookie.getValue() != null && VISITOR_ID.matcher(cookie.getValue()).matches();
    }

    /** 首次发放和续期共用同一路径，保留旧浏览器已有的 Cookie。 */
    private void setVisitor(String visitorId, HttpServletRequest request, HttpServletResponse response) {
        ResponseCookie visitor = ResponseCookie.from(VISITOR_COOKIE, visitorId)
            .path(request.getContextPath() + SAVE_PATH)
            .maxAge(COOKIE_LIFETIME)
            .httpOnly(true)
            .secure(request.isSecure())
            .sameSite("Lax")
            .build();
        response.addHeader(HttpHeaders.SET_COOKIE, visitor.toString());
    }

    /** 将完整 UUID 压缩为 22 个可直接用作 Cookie 值和文件键的字符。 */
    private String newVisitorId() {
        UUID uuid = UUID.randomUUID();
        byte[] bytes = ByteBuffer.allocate(2 * Long.BYTES)
            .putLong(uuid.getMostSignificantBits())
            .putLong(uuid.getLeastSignificantBits())
            .array();
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }
}
