package com.dijia478.visualization.controller;

import com.alibaba.fastjson2.JSON;
import com.alibaba.fastjson2.JSONObject;
import com.dijia478.visualization.service.impl.WorkCostServiceImpl;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockCookie;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import javax.servlet.http.Cookie;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Base64;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 在隔离的文件榜单上验证浏览器标识的发放、续期和覆盖。
 *
 * @author dijia478
 * @date 2026/12/30
 */
class WorkCostControllerTest {

    private static final String SAVE_PATH = "/workCost/save";
    private static final String PREPARE_PATH = SAVE_PATH + "/visitor";
    private static final String PREPARED_HEADER = "X-WorkCost-Prepared";
    private static final String REPORT = "{\"reportScore\":60.35}";
    private static final String COOKIE_NAME = "wc_id";
    private static final String SHARED_ADDRESS = "192.0.2.1";
    private static final String MOBILE_ADDRESS = "192.0.2.2";

    @TempDir
    Path directory;
    private Path file;
    private MockMvc mvc;

    @BeforeEach
    void setUp() throws IOException {
        file = directory.resolve("workCostData.json");
        Files.write(file, "{}".getBytes(StandardCharsets.UTF_8));
        WorkCostServiceImpl service = new WorkCostServiceImpl(new FileSystemResource(file));
        mvc = MockMvcBuilders.standaloneSetup(new WorkCostController(service)).build();
    }

    @Test
    void separatesBrowsersOnSameNetworkAndReplacesAfterNetworkChange() throws Exception {
        MockCookie first = visitorCookie(submit(SHARED_ADDRESS, "3.00")
            .andExpect(jsonPath("$.total").value(1)));
        MockCookie second = visitorCookie(submit(SHARED_ADDRESS, "2.00")
            .andExpect(jsonPath("$.total").value(2)));
        assertNotEquals(first.getValue(), second.getValue());

        MockCookie renewed = visitorCookie(submit(MOBILE_ADDRESS, "1.00", first)
            .andExpect(jsonPath("$.rank").value(2))
            .andExpect(jsonPath("$.total").value(2))
            .andExpect(jsonPath("$.percent").value("0.00%")));
        assertEquals(first.getValue(), renewed.getValue());
        JSONObject entries = JSON.parseObject(Files.readAllBytes(file));
        assertEquals(2, entries.size());
        assertTrue(entries.get(first.getValue()) instanceof JSONObject);
        assertEquals("1.00", entries.getJSONObject(first.getValue()).getString("result"));
        assertEquals("2.00", entries.getJSONObject(second.getValue()).getString("result"));
    }

    @Test
    void replacesInvalidCookieWithoutClaimingLegacyAddress() throws Exception {
        String legacy = "{\"192.0.2.1\":\"{\\\"result\\\":\\\"1.00\\\"}\"}";
        Files.write(file, legacy.getBytes(StandardCharsets.UTF_8));
        MockCookie cookie = visitorCookie(submit(SHARED_ADDRESS, "3.00", new Cookie(COOKIE_NAME, SHARED_ADDRESS))
            .andExpect(jsonPath("$.total").value(2)));
        assertEquals(COOKIE_NAME, cookie.getName());
        assertEquals(22, cookie.getValue().length());
        ByteBuffer bytes = ByteBuffer.wrap(Base64.getUrlDecoder().decode(cookie.getValue()));
        assertEquals(4, new UUID(bytes.getLong(), bytes.getLong()).version());
        assertTrue(cookie.isHttpOnly());
        assertTrue(cookie.getSecure());
        assertEquals(SAVE_PATH, cookie.getPath());
        assertEquals("Lax", cookie.getSameSite());
        assertEquals(Duration.ofDays(365).getSeconds(), cookie.getMaxAge());
        JSONObject stored = JSON.parseObject(Files.readAllBytes(file));
        assertEquals("1.00", stored.getJSONObject(SHARED_ADDRESS).getString("result"));
        assertFalse(stored.getJSONObject(cookie.getValue()).containsKey("ip"));
    }

    @Test
    void noVisitorOrRecordForInvalidSubmission() throws Exception {
        mvc.perform(post(SAVE_PATH).contentType(MediaType.APPLICATION_JSON).content("{\"result\":\"0.00\"}"))
            .andExpect(status().isBadRequest())
            .andExpect(header().doesNotExist(HttpHeaders.SET_COOKIE));
        assertTrue(JSON.parseObject(Files.readAllBytes(file)).isEmpty());
    }

    @Test
    void reportScoreReusesLegacyCookieAndStoresOnlyTheLatestScore() throws Exception {
        MockCookie previous = visitorCookie(submit(SHARED_ADDRESS, "1.71"));
        MockCookie first = visitorCookie(mvc.perform(post(SAVE_PATH).cookie(previous)
            .contentType(MediaType.APPLICATION_JSON).content("{\"reportScore\":\"100.00\",\"num1\":500}"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.total").value(1)));
        assertEquals(previous.getValue(), first.getValue());
        JSONObject initial = JSON.parseObject(Files.readAllBytes(file)).getJSONObject(first.getValue());
        assertEquals(1, initial.size());
        assertEquals(100, initial.getInteger("reportScore"));

        mvc.perform(post(SAVE_PATH).cookie(first)
            .contentType(MediaType.APPLICATION_JSON).content("{\"reportScore\":0}"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.total").value(1));
        JSONObject entries = JSON.parseObject(Files.readAllBytes(file));
        assertEquals(1, entries.size());
        assertEquals(0, entries.getJSONObject(first.getValue()).getInteger("reportScore"));
    }

    @Test
    void rejectsMissingAmbiguousAndOutOfRangeScoresBeforeWriting() throws Exception {
        String[] invalid = {"{}", "{\"reportScore\":1,\"result\":\"1.50\"}", "{\"reportScore\":-1}",
            "{\"reportScore\":100.01}", "{\"reportScore\":0.123}"};
        for (String json : invalid) {
            mvc.perform(post(SAVE_PATH).contentType(MediaType.APPLICATION_JSON).content(json))
                .andExpect(status().isBadRequest())
                .andExpect(header().doesNotExist(HttpHeaders.SET_COOKIE));
        }
        assertTrue(JSON.parseObject(Files.readAllBytes(file)).isEmpty());
    }

    @Test
    void preparesWithoutWritingAndReusesIdentityAfterLostReceipt() throws Exception {
        MockCookie visitor = visitorCookie(mvc.perform(post(PREPARE_PATH).secure(true)).andExpect(status().isOk()));
        assertTrue(visitor.isHttpOnly());
        assertEquals(SAVE_PATH, visitor.getPath());
        mvc.perform(post(PREPARE_PATH).secure(true).cookie(visitor))
            .andExpect(status().isOk())
            .andExpect(header().doesNotExist(HttpHeaders.SET_COOKIE));
        assertTrue(JSON.parseObject(Files.readAllBytes(file)).isEmpty());

        for (int attempt = 0; attempt < 2; attempt++) {
            mvc.perform(post(SAVE_PATH).secure(true).cookie(visitor).header(PREPARED_HEADER, "1")
                .contentType(MediaType.APPLICATION_JSON).content(REPORT))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1));
        }
        JSONObject entries = JSON.parseObject(Files.readAllBytes(file));
        assertEquals(1, entries.size());
        assertTrue(entries.containsKey(visitor.getValue()));
    }

    @Test
    void refusesPreparedSubmissionWhenBrowserDidNotKeepCookie() throws Exception {
        mvc.perform(post(SAVE_PATH).header(PREPARED_HEADER, "1").contentType(MediaType.APPLICATION_JSON)
            .content(REPORT))
            .andExpect(status().isPreconditionRequired())
            .andExpect(header().doesNotExist(HttpHeaders.SET_COOKIE));
        assertTrue(JSON.parseObject(Files.readAllBytes(file)).isEmpty());
    }

    private ResultActions submit(String address, String score, Cookie... cookies) throws Exception {
        MockHttpServletRequestBuilder request = post(SAVE_PATH).secure(true)
            .header("X-Forwarded-For", address)
            .contentType(MediaType.APPLICATION_JSON)
            .content("{\"result\":\"" + score + "\"}");
        if (cookies.length > 0) {
            request.cookie(cookies);
        }
        return mvc.perform(request).andExpect(status().isOk());
    }

    private MockCookie visitorCookie(ResultActions result) throws Exception {
        String cookie = result.andExpect(header().exists(HttpHeaders.SET_COOKIE))
            .andReturn().getResponse().getHeader(HttpHeaders.SET_COOKIE);
        return MockCookie.parse(cookie);
    }
}
